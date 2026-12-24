//! One note per source: the passages of a page or a document are collected in one note.

use chrono::Utc;
use sqlx::SqliteConnection;
use uuid::Uuid;

use super::note_capture::{capture_session, drop_folder_made_for, insert_capture, SavedCapture};
use super::{DatabaseError, DbResult, NoteRepository};
use crate::core::capture::{with_passage, without_passage, SourceNote};

/// A note whose text changed outside the editor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RewrittenNote {
    pub id: Uuid,
    pub title: String,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct Collected {
    pub saved: SavedCapture,
    /// The older note that got the passage, None when a note was started for it.
    pub rewritten: Option<RewrittenNote>,
}

impl NoteRepository {
    /// Adds a passage to the note of its source in `session`, or starts that note.
    pub async fn collect_passage(&self, session: Option<Uuid>, note: &SourceNote, block: &str) -> DbResult<Collected> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let session = capture_session(&mut tx, session).await?;
        let (collected, new_title) = collect(&mut tx, session, note, block).await?;
        tx.commit().await?;
        if let Some(title) = new_title {
            self.link_new_capture(collected.saved.note_id, &title).await;
        }
        Ok(collected)
    }

    /// Takes a passage out of the note of its source. None when the note held nothing else: it is gone then.
    pub async fn take_out_passage(&self, id: Uuid, note: &SourceNote, block: &str) -> DbResult<Option<RewrittenNote>> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let rest = take_out(&mut tx, id, note, block).await?;
        tx.commit().await?;
        Ok(rest)
    }

    /// Moves a passage to the note of its source in another session. Gives back what is left of the old note too.
    pub async fn move_passage(
        &self,
        id: Uuid,
        session: Uuid,
        note: &SourceNote,
        block: &str,
    ) -> DbResult<(Collected, Option<RewrittenNote>)> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let target: Option<(String, String)> = sqlx::query_as("SELECT id, title FROM research_sessions WHERE id = ?")
            .bind(session.to_string())
            .fetch_optional(&mut *tx)
            .await?;
        let target = target.ok_or_else(|| DatabaseError::SessionNotFound { id: session.to_string() })?;
        let is_there: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM notes WHERE id = ?)")
            .bind(id.to_string())
            .fetch_one(&mut *tx)
            .await?;
        if !is_there {
            return Err(DatabaseError::NoteNotFound { id: id.to_string() });
        }
        // first out: in the same session it goes back into the same note
        let rest = take_out(&mut tx, id, note, block).await?;
        let (collected, new_title) = collect(&mut tx, target, note, block).await?;
        if new_title.is_some() {
            // the user picked its session, so it does not wait in the Inbox
            sqlx::query("UPDATE notes SET sorted_at = ? WHERE id = ?")
                .bind(Utc::now().to_rfc3339())
                .bind(collected.saved.note_id.to_string())
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        if let Some(title) = new_title {
            self.link_new_capture(collected.saved.note_id, &title).await;
        }
        Ok((collected, rest))
    }
}

/// Also gives back the title when a note was started.
async fn collect(
    tx: &mut SqliteConnection,
    (session_id, session_title): (String, String),
    note: &SourceNote,
    block: &str,
) -> DbResult<(Collected, Option<String>)> {
    let started: Option<(String, String, String)> = sqlx::query_as(
        "SELECT id, title, content FROM notes
         WHERE session_id = ? AND note_type = 'capture' AND capture_source = ?
         ORDER BY created_at LIMIT 1",
    )
    .bind(&session_id)
    .bind(&note.heading)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((id, title, before)) = started else {
        let content = with_passage(&note.heading, block);
        let (note_id, title) = insert_capture(tx, &session_id, &note.title, &content, Some(&note.heading)).await?;
        return Ok((Collected { saved: SavedCapture { note_id, session_id, session_title }, rewritten: None }, Some(title)));
    };
    let note_id = Uuid::parse_str(&id).map_err(|_| DatabaseError::InvalidUuid { value: id })?;
    let content = with_passage(&before, block);
    write(tx, note_id, &content).await?;
    let rewritten = Some(RewrittenNote { id: note_id, title, content });
    Ok((Collected { saved: SavedCapture { note_id, session_id, session_title }, rewritten }, None))
}

async fn take_out(tx: &mut SqliteConnection, id: Uuid, note: &SourceNote, block: &str) -> DbResult<Option<RewrittenNote>> {
    let found: Option<(String, String, Option<String>, String)> =
        sqlx::query_as("SELECT title, content, folder_id, created_at FROM notes WHERE id = ? AND note_type = 'capture'")
            .bind(id.to_string())
            .fetch_optional(&mut *tx)
            .await?;
    // already taken out with its note
    let Some((title, before, folder_id, created_at)) = found else { return Ok(None) };
    let content = without_passage(&before, block).ok_or_else(|| DatabaseError::ValidationError {
        field: "content".into(),
        message: "the passage was changed in the note".into(),
    })?;
    let left = content.trim();
    if left.is_empty() || left == note.heading {
        sqlx::query("DELETE FROM notes WHERE id = ?").bind(id.to_string()).execute(&mut *tx).await?;
        drop_folder_made_for(tx, folder_id.as_deref(), &created_at).await?;
        return Ok(None);
    }
    write(tx, id, &content).await?;
    Ok(Some(RewrittenNote { id, title, content }))
}

async fn write(tx: &mut SqliteConnection, id: Uuid, content: &str) -> DbResult<()> {
    sqlx::query("UPDATE notes SET content = ?, updated_at = ? WHERE id = ?")
        .bind(content)
        .bind(Utc::now().to_rfc3339())
        .bind(id.to_string())
        .execute(&mut *tx)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use sqlx::sqlite::SqlitePoolOptions;
    use sqlx::SqlitePool;

    use super::super::SessionRepository;
    use super::*;

    async fn setup() -> (Arc<SqlitePool>, NoteRepository, SessionRepository) {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        (pool.clone(), NoteRepository::new(pool.clone()), SessionRepository::new(pool))
    }

    fn source(title: &str) -> SourceNote {
        SourceNote { title: title.into(), heading: format!("{title} · Chrome") }
    }

    /// (session title, note title, text) of every note, oldest first.
    async fn all(pool: &SqlitePool) -> Vec<(String, String, String)> {
        sqlx::query_as(
            "SELECT s.title, n.title, n.content FROM notes n JOIN research_sessions s ON s.id = n.session_id ORDER BY n.rowid",
        )
        .fetch_all(pool)
        .await
        .unwrap()
    }

    fn row(session: &str, title: &str, content: &str) -> (String, String, String) {
        (session.into(), title.into(), content.into())
    }

    async fn count(pool: &SqlitePool, table: &str) -> i64 {
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}"))).fetch_one(pool).await.unwrap()
    }

    #[tokio::test]
    async fn passages_of_one_source_go_into_one_note() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let first = notes.collect_passage(Some(thesis.id), &source("Paper"), "> one").await.unwrap();
        assert_eq!(first.rewritten, None);
        let second = notes.collect_passage(Some(thesis.id), &source("Paper"), "> two").await.unwrap();
        let text = "Paper · Chrome\n\n> one\n\n> two";
        let rewritten = RewrittenNote { id: first.saved.note_id, title: "Paper".into(), content: text.into() };
        assert_eq!((second.saved.note_id, second.rewritten), (first.saved.note_id, Some(rewritten)));
        notes.collect_passage(Some(thesis.id), &source("Paper 2"), "> three").await.unwrap();
        assert_eq!(all(&pool).await, [row("Thesis", "Paper", text), row("Thesis", "Paper 2", "Paper 2 · Chrome\n\n> three")]);
        assert_eq!(count(&pool, "notes_fts WHERE notes_fts MATCH 'two'").await, 1);
    }

    #[tokio::test]
    async fn the_note_is_found_after_the_user_renames_and_writes_in_it() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        // a note of one passage that only has the same title
        notes.save_capture(Some(thesis.id), "Paper", "> x\n\nPaper · Chrome").await.unwrap();
        let saved = notes.collect_passage(Some(thesis.id), &source("Paper"), "> one").await.unwrap().saved;
        notes.update(saved.note_id, "My reading".into(), "Paper · Chrome\n\n> one\n\nmine\n".into()).await.unwrap();
        notes.collect_passage(Some(thesis.id), &source("Paper"), "> two").await.unwrap();
        assert_eq!(
            all(&pool).await,
            [row("Thesis", "Paper", "> x\n\nPaper · Chrome"), row("Thesis", "My reading", "Paper · Chrome\n\n> one\n\nmine\n\n> two")]
        );
    }

    #[tokio::test]
    async fn the_note_is_found_whatever_the_user_does_to_its_first_line() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let paper = source("Paper");
        let id = notes.collect_passage(Some(thesis.id), &paper, "> one").await.unwrap().saved.note_id;
        for (edited, passage, expected) in [
            ("> one", "> two", "> one\n\n> two"),
            ("Paper (2024)\n\n> one", "> three", "Paper (2024)\n\n> one\n\n> three"),
            ("", "> four", "> four"),
        ] {
            notes.update(id, "Paper".into(), edited.into()).await.unwrap();
            notes.collect_passage(Some(thesis.id), &paper, passage).await.unwrap();
            assert_eq!(all(&pool).await, [row("Thesis", "Paper", expected)]);
        }
        // nothing is left, not even the first line: no empty note stays
        assert_eq!(notes.take_out_passage(id, &paper, "> four").await.unwrap(), None);
        assert_eq!(count(&pool, "notes").await, 0);
    }

    #[tokio::test]
    async fn a_note_that_only_starts_with_the_same_line_is_left_alone() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        notes.save_capture(Some(thesis.id), "Mine", "Paper · Chrome\n\nmine").await.unwrap();
        notes.collect_passage(Some(thesis.id), &source("Paper"), "> one").await.unwrap();
        assert_eq!(
            all(&pool).await,
            [row("Thesis", "Mine", "Paper · Chrome\n\nmine"), row("Thesis", "Paper", "Paper · Chrome\n\n> one")]
        );
    }

    #[tokio::test]
    async fn a_note_back_from_the_trash_still_knows_its_source() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let id = notes.collect_passage(Some(thesis.id), &source("Paper"), "> one").await.unwrap().saved.note_id;
        notes.update(id, "Paper".into(), "> one".into()).await.unwrap();
        notes.delete(id).await.unwrap();
        notes.restore(id).await.unwrap();
        notes.collect_passage(Some(thesis.id), &source("Paper"), "> two").await.unwrap();
        assert_eq!(all(&pool).await, [row("Thesis", "Paper", "> one\n\n> two")]);

        // put in the trash by a version that did not know the column
        notes.delete(id).await.unwrap();
        sqlx::query("UPDATE trash SET payload = json_remove(payload, '$.note.capture_source')").execute(&*pool).await.unwrap();
        notes.restore(id).await.unwrap();
        assert_eq!(count(&pool, "notes WHERE capture_source IS NULL").await, 1);
    }

    #[tokio::test]
    async fn undo_takes_out_only_the_last_passage() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let paper = source("Paper");
        let id = notes.collect_passage(Some(thesis.id), &paper, "> one").await.unwrap().saved.note_id;
        notes.collect_passage(Some(thesis.id), &paper, "> two").await.unwrap();
        let rest = notes.take_out_passage(id, &paper, "> two").await.unwrap().unwrap();
        assert_eq!(rest.content, "Paper · Chrome\n\n> one");
        assert_eq!(all(&pool).await, [row("Thesis", "Paper", "Paper · Chrome\n\n> one")]);
        // changed in the editor meanwhile: nothing is lost
        assert!(notes.take_out_passage(id, &paper, "> two").await.is_err());
        assert_eq!(count(&pool, "notes").await, 1);

        assert_eq!(notes.take_out_passage(id, &paper, "> one").await.unwrap(), None);
        for table in ["notes", "folders", "trash"] {
            assert_eq!(count(&pool, table).await, 0, "{table}");
        }
        // pressing Undo twice is harmless
        assert_eq!(notes.take_out_passage(id, &paper, "> one").await.unwrap(), None);
    }

    #[tokio::test]
    async fn undo_never_removes_what_the_user_wrote() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let id = notes.collect_passage(Some(thesis.id), &source("Paper"), "> one").await.unwrap().saved.note_id;
        notes.update(id, "Paper".into(), "Paper · Chrome\n\n> one\n\nmine".into()).await.unwrap();
        notes.take_out_passage(id, &source("Paper"), "> one").await.unwrap().unwrap();
        assert_eq!(all(&pool).await, [row("Thesis", "Paper", "Paper · Chrome\n\nmine")]);
    }

    #[tokio::test]
    async fn a_passage_moves_without_the_others() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        let paper = source("Paper");
        let id = notes.collect_passage(Some(thesis.id), &paper, "> one").await.unwrap().saved.note_id;
        notes.collect_passage(Some(thesis.id), &paper, "> two").await.unwrap();

        let (moved, rest) = notes.move_passage(id, reading.id, &paper, "> two").await.unwrap();
        assert_eq!((moved.saved.session_title.as_str(), moved.rewritten), ("Reading", None));
        assert_eq!(rest.unwrap().content, "Paper · Chrome\n\n> one");
        assert_eq!(all(&pool).await, [row("Thesis", "Paper", "Paper · Chrome\n\n> one"), row("Reading", "Paper", "Paper · Chrome\n\n> two")]);

        // the last one leaves no empty note and no empty folder, and joins the note that is there
        let (moved, rest) = notes.move_passage(id, reading.id, &paper, "> one").await.unwrap();
        assert_eq!((moved.rewritten.unwrap().content.as_str(), rest), ("Paper · Chrome\n\n> two\n\n> one", None));
        assert_eq!((count(&pool, "notes").await, count(&pool, "folders").await, count(&pool, "trash").await), (1, 1, 0));
    }

    #[tokio::test]
    async fn a_move_that_fails_changes_nothing() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let gone = sessions.create("Gone".into(), None).await.unwrap();
        sessions.delete(gone.id).await.unwrap();
        let paper = source("Paper");
        let id = notes.collect_passage(Some(thesis.id), &paper, "> one").await.unwrap().saved.note_id;
        let before = all(&pool).await;
        assert!(notes.move_passage(id, gone.id, &paper, "> one").await.is_err());
        assert!(notes.move_passage(id, thesis.id, &paper, "> other").await.is_err());
        assert_eq!(all(&pool).await, before);
        // a note the user deleted does not come back in another session
        notes.delete(id).await.unwrap();
        assert!(notes.move_passage(id, thesis.id, &paper, "> one").await.is_err());
        assert_eq!(count(&pool, "notes").await, 0);
    }

    #[tokio::test]
    async fn without_a_session_it_goes_to_quick_notes() {
        let (pool, notes, _) = setup().await;
        notes.collect_passage(None, &source("Paper"), "> one").await.unwrap();
        notes.collect_passage(None, &source("Paper"), "> two").await.unwrap();
        assert_eq!(all(&pool).await, [row("Quick Notes", "Paper", "Paper · Chrome\n\n> one\n\n> two")]);
    }
}
