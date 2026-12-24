use super::session::unique_name;
use super::{DbResult, NoteRepository, SessionRepository};
use chrono::Utc;
use sqlx::{Sqlite, SqliteConnection, Transaction};
use uuid::Uuid;

const CAPTURES_FOLDER: &str = "Captures";

#[derive(Debug, Clone)]
pub struct SavedCapture {
    pub note_id: Uuid,
    pub session_id: String,
    pub session_title: String,
}

impl NoteRepository {
    /// Saves a passage from another app into the "Captures" folder of `session`,
    /// or of Quick Notes when that session is gone.
    pub async fn save_capture(
        &self,
        session: Option<Uuid>,
        title: &str,
        content: &str,
    ) -> DbResult<SavedCapture> {
        // takes the write lock first: the title and folder checks must still hold at the insert
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let (session_id, session_title) = capture_session(&mut tx, session).await?;
        let (note_id, title) = insert_capture(&mut tx, &session_id, title, content, None).await?;
        tx.commit().await?;
        self.link_new_capture(note_id, &title).await;
        Ok(SavedCapture { note_id, session_id, session_title })
    }

    /// The passage is saved by now; links that already point at this title can wait for the next edit.
    pub(super) async fn link_new_capture(&self, id: Uuid, title: &str) {
        if let Err(e) = self.resolve_incoming_links(id, title, &Utc::now().to_rfc3339()).await {
            log::warn!("[Capture] Could not resolve links to the note: {e}");
        }
    }

    /// Rewrites the text of a captured note. Gives back its title and the new text, or None when the note is gone.
    pub async fn rewrite_capture(
        &self,
        id: Uuid,
        rewrite: impl FnOnce(&str) -> String,
    ) -> DbResult<Option<(String, String)>> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let note: Option<(String, String)> =
            sqlx::query_as("SELECT title, content FROM notes WHERE id = ? AND note_type = 'capture'")
                .bind(id.to_string())
                .fetch_optional(&mut *tx)
                .await?;
        let Some((title, before)) = note else { return Ok(None) };
        let content = rewrite(&before);
        sqlx::query("UPDATE notes SET content = ?, updated_at = ? WHERE id = ?")
            .bind(&content)
            .bind(Utc::now().to_rfc3339())
            .bind(id.to_string())
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(Some((title, content)))
    }

    /// Moves a captured note to the "Captures" folder of another session. None when either is gone.
    pub async fn move_capture(&self, id: Uuid, session: Uuid) -> DbResult<Option<SavedCapture>> {
        let (id_str, session_id) = (id.to_string(), session.to_string());
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let session_title: Option<String> = sqlx::query_scalar("SELECT title FROM research_sessions WHERE id = ?")
            .bind(&session_id)
            .fetch_optional(&mut *tx)
            .await?;
        let note: Option<(String, Option<String>, Option<String>, String)> = sqlx::query_as(
            "SELECT title, session_id, folder_id, created_at FROM notes WHERE id = ? AND note_type = 'capture'",
        )
        .bind(&id_str)
        .fetch_optional(&mut *tx)
        .await?;
        let (Some(session_title), Some((title, from_session, from_folder, saved_at))) = (session_title, note) else {
            return Ok(None);
        };
        let moved = SavedCapture { note_id: id, session_id, session_title };
        if from_session.as_ref() == Some(&moved.session_id) {
            return Ok(Some(moved));
        }

        let folder_id = captures_folder(&mut tx, &moved.session_id, &saved_at).await?;
        let new_title = free_title(&mut tx, &moved.session_id, &title).await?;
        // updated_at stays: moving is not an edit, so Undo can still remove the note for good
        sqlx::query("UPDATE notes SET session_id = ?, folder_id = ?, title = ? WHERE id = ?")
            .bind(&moved.session_id)
            .bind(&folder_id)
            .bind(&new_title)
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        drop_folder_made_for(&mut tx, from_folder.as_deref(), &saved_at).await?;
        tx.commit().await?;

        if new_title != title {
            self.link_new_capture(id, &new_title).await;
        }
        Ok(Some(moved))
    }

    /// Takes back a passage that was just saved, and the folder if it was made for it.
    /// A note edited since then goes to the trash instead.
    pub async fn undo_capture(&self, id: Uuid) -> DbResult<()> {
        let id_str = id.to_string();
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let untouched: Option<(Option<String>, String)> = sqlx::query_as(
            "SELECT folder_id, created_at FROM notes
             WHERE id = ? AND note_type = 'capture' AND updated_at = created_at",
        )
        .bind(&id_str)
        .fetch_optional(&mut *tx)
        .await?;
        let Some((folder_id, saved_at)) = untouched else {
            drop(tx);
            self.delete(id).await?;
            return Ok(());
        };

        sqlx::query("DELETE FROM notes WHERE id = ?").bind(&id_str).execute(&mut *tx).await?;
        drop_folder_made_for(&mut tx, folder_id.as_deref(), &saved_at).await?;
        tx.commit().await?;
        Ok(())
    }
}

/// Id and title of `session`, or of Quick Notes when that session is gone.
pub(super) async fn capture_session(
    tx: &mut Transaction<'_, Sqlite>,
    session: Option<Uuid>,
) -> DbResult<(String, String)> {
    let open: Option<(String, String)> = sqlx::query_as("SELECT id, title FROM research_sessions WHERE id = ?")
        .bind(session.map(|id| id.to_string()))
        .fetch_optional(&mut **tx)
        .await?;
    if let Some(open) = open {
        return Ok(open);
    }
    let id = SessionRepository::quick_notes_in_tx(tx).await?;
    let title = sqlx::query_scalar("SELECT title FROM research_sessions WHERE id = ?").bind(&id).fetch_one(&mut **tx).await?;
    Ok((id, title))
}

/// `source` is set on a note that collects the passages of one source. Gives back the id and the title the note got.
pub(super) async fn insert_capture(
    tx: &mut SqliteConnection,
    session_id: &str,
    title: &str,
    content: &str,
    source: Option<&str>,
) -> DbResult<(Uuid, String)> {
    let now = Utc::now().to_rfc3339();
    let folder_id = captures_folder(tx, session_id, &now).await?;
    let title = free_title(tx, session_id, title).await?;
    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO notes (id, session_id, folder_id, title, content, note_type, created_at, updated_at, capture_source)
         VALUES (?1, ?2, ?3, ?4, ?5, 'capture', ?6, ?6, ?7)",
    )
    .bind(id.to_string())
    .bind(session_id)
    .bind(&folder_id)
    .bind(&title)
    .bind(content)
    .bind(&now)
    .bind(source)
    .execute(&mut *tx)
    .await?;
    Ok((id, title))
}

/// The "Captures" folder of a session. A new one gets the time of the note it is made for.
async fn captures_folder(tx: &mut SqliteConnection, session_id: &str, saved_at: &str) -> DbResult<String> {
    let folder: Option<String> = sqlx::query_scalar(
        "SELECT id FROM folders WHERE session_id = ? AND name = ? AND parent_folder_id IS NULL
         ORDER BY created_at LIMIT 1",
    )
    .bind(session_id)
    .bind(CAPTURES_FOLDER)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(id) = folder {
        return Ok(id);
    }
    let id = Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO folders (id, name, session_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)")
        .bind(&id)
        .bind(CAPTURES_FOLDER)
        .bind(session_id)
        .bind(saved_at)
        .execute(&mut *tx)
        .await?;
    Ok(id)
}

/// Removes the folder that was made for a note saved at `saved_at`, if it is empty now.
pub(super) async fn drop_folder_made_for(tx: &mut SqliteConnection, folder_id: Option<&str>, saved_at: &str) -> DbResult<()> {
    sqlx::query(
        "DELETE FROM folders WHERE id = ?1 AND created_at = ?2
           AND NOT EXISTS (SELECT 1 FROM notes WHERE folder_id = ?1)
           AND NOT EXISTS (SELECT 1 FROM folders WHERE parent_folder_id = ?1)",
    )
    .bind(folder_id)
    .bind(saved_at)
    .execute(&mut *tx)
    .await?;
    Ok(())
}

async fn free_title(tx: &mut SqliteConnection, session_id: &str, title: &str) -> DbResult<String> {
    let taken: Vec<String> = sqlx::query_scalar("SELECT title FROM notes WHERE session_id = ?")
        .bind(session_id)
        .fetch_all(&mut *tx)
        .await?;
    Ok(unique_name(title, &taken.into_iter().collect()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;
    use sqlx::SqlitePool;
    use std::sync::Arc;

    async fn setup() -> (Arc<SqlitePool>, NoteRepository, SessionRepository) {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        (pool.clone(), NoteRepository::new(pool.clone()), SessionRepository::new(pool))
    }

    /// (session title, folder name, note title) of every note, oldest first.
    async fn placed(pool: &SqlitePool) -> Vec<(String, String, String)> {
        sqlx::query_as(
            "SELECT s.title, f.name, n.title FROM notes n
             JOIN research_sessions s ON s.id = n.session_id
             JOIN folders f ON f.id = n.folder_id AND f.session_id = n.session_id
             ORDER BY n.rowid",
        )
        .fetch_all(pool)
        .await
        .unwrap()
    }

    fn row(session: &str, title: &str) -> (String, String, String) {
        (session.into(), "Captures".into(), title.into())
    }

    #[tokio::test]
    async fn same_passage_twice_gives_two_notes_in_one_folder() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();

        let first = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap();
        let second = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap();

        assert_ne!(first.note_id, second.note_id);
        assert_eq!((first.session_id, first.session_title), (thesis.id.to_string(), "Thesis".to_string()));
        assert_eq!(placed(&pool).await, [row("Thesis", "Attention"), row("Thesis", "Attention (2)")]);
        let folders: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM folders").fetch_one(&*pool).await.unwrap();
        assert_eq!(folders, 1);
    }

    #[tokio::test]
    async fn no_session_or_a_deleted_one_falls_back_to_quick_notes() {
        let (pool, notes, sessions) = setup().await;
        let gone = sessions.create("Old".into(), None).await.unwrap();
        sessions.delete(gone.id).await.unwrap();

        notes.save_capture(Some(gone.id), "One", "> 1").await.unwrap();
        notes.save_capture(None, "Two", "> 2").await.unwrap();

        assert_eq!(placed(&pool).await, [row("Quick Notes", "One"), row("Quick Notes", "Two")]);
        assert_eq!(sessions.find_all().await.unwrap().len(), 1);
    }

    async fn count(pool: &SqlitePool, table: &str) -> i64 {
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}"))).fetch_one(pool).await.unwrap()
    }

    #[tokio::test]
    async fn undo_leaves_nothing_behind() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let saved = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap();
        notes.undo_capture(saved.note_id).await.unwrap();
        for table in ["notes", "folders", "trash"] {
            assert_eq!(count(&pool, table).await, 0, "{table}");
        }
    }

    #[tokio::test]
    async fn undo_keeps_the_other_captures_and_a_folder_the_user_made() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let first = notes.save_capture(Some(thesis.id), "One", "> 1").await.unwrap();
        notes.save_capture(Some(thesis.id), "Two", "> 2").await.unwrap();
        notes.undo_capture(first.note_id).await.unwrap();
        assert_eq!(placed(&pool).await, [row("Thesis", "Two")]);

        let other = sessions.create("Other".into(), None).await.unwrap();
        sqlx::query("INSERT INTO folders (id, name, session_id, created_at, updated_at) VALUES ('mine', 'Captures', ?, 'then', 'then')")
            .bind(other.id.to_string())
            .execute(&*pool)
            .await
            .unwrap();
        let third = notes.save_capture(Some(other.id), "Three", "> 3").await.unwrap();
        notes.undo_capture(third.note_id).await.unwrap();
        assert_eq!(count(&pool, "folders WHERE id = 'mine'").await, 1);
    }

    #[tokio::test]
    async fn undo_of_an_edited_note_can_still_be_restored() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let saved = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap();
        notes.update(saved.note_id, "Attention".into(), "> a\n\nmy own words".into()).await.unwrap();
        notes.undo_capture(saved.note_id).await.unwrap();
        assert_eq!((count(&pool, "notes").await, count(&pool, "trash").await), (0, 1));
        // pressing Undo twice is harmless
        notes.undo_capture(saved.note_id).await.unwrap();
    }

    #[tokio::test]
    async fn a_thought_is_written_into_the_note_and_can_be_found() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let saved = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap();
        let written = notes.rewrite_capture(saved.note_id, |text| format!("{text}\n\nquadratic")).await.unwrap();
        assert_eq!(written, Some(("Attention".to_string(), "> a\n\nquadratic".to_string())));
        assert_eq!(count(&pool, "notes_fts WHERE notes_fts MATCH 'quadratic'").await, 1);
        // the reader's own words: Undo must not destroy them
        notes.undo_capture(saved.note_id).await.unwrap();
        assert_eq!((count(&pool, "notes").await, count(&pool, "trash").await), (0, 1));
        assert_eq!(notes.rewrite_capture(saved.note_id, |text| text.into()).await.unwrap(), None);
    }

    #[tokio::test]
    async fn moving_a_capture_leaves_no_empty_folder_and_can_be_undone() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        let saved = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap();

        let moved = notes.move_capture(saved.note_id, reading.id).await.unwrap().unwrap();
        assert_eq!((moved.note_id, moved.session_title.as_str()), (saved.note_id, "Reading"));
        assert_eq!(placed(&pool).await, [row("Reading", "Attention")]);
        assert_eq!(count(&pool, "folders").await, 1);

        notes.undo_capture(saved.note_id).await.unwrap();
        for table in ["notes", "folders", "trash"] {
            assert_eq!(count(&pool, table).await, 0, "{table}");
        }
    }

    #[tokio::test]
    async fn moving_a_capture_respects_what_is_already_there() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        notes.save_capture(Some(reading.id), "Attention", "> old").await.unwrap();
        notes.save_capture(Some(thesis.id), "Other", "> stays").await.unwrap();
        let saved = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap();

        notes.move_capture(saved.note_id, reading.id).await.unwrap().unwrap();
        assert_eq!(placed(&pool).await, [row("Reading", "Attention"), row("Thesis", "Other"), row("Reading", "Attention (2)")]);
        // back to where it is now: nothing changes
        notes.move_capture(saved.note_id, reading.id).await.unwrap().unwrap();
        assert_eq!(placed(&pool).await[2], row("Reading", "Attention (2)"));

        sessions.delete(thesis.id).await.unwrap();
        assert!(notes.move_capture(saved.note_id, thesis.id).await.unwrap().is_none());
        assert_eq!(placed(&pool).await[2], row("Reading", "Attention (2)"));
        notes.undo_capture(saved.note_id).await.unwrap();
        assert!(notes.move_capture(saved.note_id, reading.id).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn a_captured_note_can_be_found_by_its_text() {
        let (_pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        notes.save_capture(Some(thesis.id), "Attention", "> quadratic cost").await.unwrap();
        let hits: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM notes_fts WHERE notes_fts MATCH 'quadratic'")
            .fetch_one(&*notes.pool)
            .await
            .unwrap();
        assert_eq!(hits, 1);
    }
}
