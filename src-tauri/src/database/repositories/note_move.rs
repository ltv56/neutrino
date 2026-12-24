//! Moving a note to another session, and back.

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use uuid::Uuid;

use super::note_capture::{captures_folder, drop_folder_made_for, free_title};
use super::{DatabaseError, DbResult, NoteRepository, SessionRepository};

/// Where a note is, to put it back there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NotePlace {
    pub session_id: Option<String>,
    pub folder_id: Option<String>,
    pub title: String,
    pub sorted_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MovedNote {
    pub session_title: String,
    /// Another one than before when a note there has the old title.
    pub title: String,
    pub from: NotePlace,
}

impl NoteRepository {
    /// Moves a note to another session: a captured one to its "Captures" folder, others to the top.
    /// Either way the user has decided about it, so it leaves the Inbox.
    pub async fn move_note(&self, id: Uuid, session: Uuid) -> DbResult<MovedNote> {
        // takes the write lock first: the title and folder checks must still hold at the update
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let session_id = session.to_string();
        let session_title = session_title(&mut tx, &session_id).await?;
        let Found { place: from, note_type, saved_at } = find(&mut tx, id).await?;
        let mut to = NotePlace { sorted_at: Some(Utc::now().to_rfc3339()), ..from.clone() };
        if from.session_id.as_ref() != Some(&session_id) {
            to.folder_id = match note_type.as_str() {
                "capture" => Some(captures_folder(&mut tx, &session_id, &saved_at).await?),
                _ => None,
            };
            to.title = free_title(&mut tx, &session_id, &from.title).await?;
            to.session_id = Some(session_id);
        }
        put(&mut tx, id, &to).await?;
        drop_folder_made_for(&mut tx, from.folder_id.as_deref(), &saved_at).await?;
        tx.commit().await?;

        if to.title != from.title {
            self.link_new_capture(id, &to.title).await;
        }
        Ok(MovedNote { session_title, title: to.title, from })
    }

    /// Undo of `move_note`. Gives back the title the note has now.
    pub async fn put_back(&self, id: Uuid, place: &NotePlace) -> DbResult<String> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let Found { place: now, note_type, saved_at } = find(&mut tx, id).await?;
        let mut to = NotePlace { sorted_at: place.sorted_at.clone(), ..now.clone() };
        if now.session_id != place.session_id {
            let session_id = match &place.session_id {
                Some(session_id) => session_id.clone(),
                // where the app puts a note without a session
                None => SessionRepository::quick_notes_in_tx(&mut tx).await?,
            };
            session_title(&mut tx, &session_id).await?;
            let folder: Option<String> = sqlx::query_scalar("SELECT id FROM folders WHERE id = ? AND session_id = ?")
                .bind(&place.folder_id)
                .bind(&session_id)
                .fetch_optional(&mut *tx)
                .await?;
            to.folder_id = match folder {
                // the move removed the folder that was made for this note
                None if place.folder_id.is_some() && note_type == "capture" => {
                    Some(captures_folder(&mut tx, &session_id, &saved_at).await?)
                }
                folder => folder,
            };
            to.title = free_title(&mut tx, &session_id, &place.title).await?;
            to.session_id = Some(session_id);
        }
        put(&mut tx, id, &to).await?;
        drop_folder_made_for(&mut tx, now.folder_id.as_deref(), &saved_at).await?;
        tx.commit().await?;

        if to.title != now.title {
            self.link_new_capture(id, &to.title).await;
        }
        Ok(to.title)
    }
}

struct Found {
    place: NotePlace,
    note_type: String,
    saved_at: String,
}

async fn find(tx: &mut SqliteConnection, id: Uuid) -> DbResult<Found> {
    let row: Option<(Option<String>, Option<String>, String, Option<String>, String, String)> = sqlx::query_as(
        "SELECT session_id, folder_id, title, sorted_at, note_type, created_at FROM notes WHERE id = ?",
    )
    .bind(id.to_string())
    .fetch_optional(&mut *tx)
    .await?;
    let Some((session_id, folder_id, title, sorted_at, note_type, saved_at)) = row else {
        return Err(DatabaseError::NoteNotFound { id: id.to_string() });
    };
    Ok(Found { place: NotePlace { session_id, folder_id, title, sorted_at }, note_type, saved_at })
}

/// `updated_at` stays: moving is not an edit, so the capture card's Undo can still remove the note for good.
async fn put(tx: &mut SqliteConnection, id: Uuid, place: &NotePlace) -> DbResult<()> {
    sqlx::query("UPDATE notes SET session_id = ?, folder_id = ?, title = ?, sorted_at = ? WHERE id = ?")
        .bind(&place.session_id)
        .bind(&place.folder_id)
        .bind(&place.title)
        .bind(&place.sorted_at)
        .bind(id.to_string())
        .execute(&mut *tx)
        .await?;
    Ok(())
}

async fn session_title(tx: &mut SqliteConnection, id: &str) -> DbResult<String> {
    sqlx::query_scalar("SELECT title FROM research_sessions WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| DatabaseError::SessionNotFound { id: id.to_string() })
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use sqlx::sqlite::SqlitePoolOptions;
    use sqlx::SqlitePool;

    use super::*;

    async fn setup() -> (Arc<SqlitePool>, NoteRepository, SessionRepository) {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        (pool.clone(), NoteRepository::new(pool.clone()), SessionRepository::new(pool))
    }

    /// (session title, folder name, note title) of every note, oldest first.
    async fn placed(pool: &SqlitePool) -> Vec<(String, Option<String>, String)> {
        sqlx::query_as(
            "SELECT s.title, f.name, n.title FROM notes n
             JOIN research_sessions s ON s.id = n.session_id
             LEFT JOIN folders f ON f.id = n.folder_id AND f.session_id = n.session_id
             ORDER BY n.rowid",
        )
        .fetch_all(pool)
        .await
        .unwrap()
    }

    fn row(session: &str, folder: Option<&str>, title: &str) -> (String, Option<String>, String) {
        (session.into(), folder.map(Into::into), title.into())
    }

    /// Everything about a note that Undo must bring back.
    async fn full(pool: &SqlitePool, id: Uuid) -> (Option<String>, Option<String>, String, Option<String>, String) {
        sqlx::query_as("SELECT session_id, folder_id, title, sorted_at, updated_at FROM notes WHERE id = ?")
            .bind(id.to_string())
            .fetch_one(pool)
            .await
            .unwrap()
    }

    async fn folder(pool: &SqlitePool, id: &str, session: Uuid) {
        sqlx::query("INSERT INTO folders (id, name, session_id, created_at, updated_at) VALUES (?1, ?1, ?2, 'then', 'then')")
            .bind(id)
            .bind(session.to_string())
            .execute(pool)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn a_moved_note_is_sorted_and_undo_puts_it_back() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        notes.create(Some(reading.id), None, None, "Attention".into(), "old".into(), "concept".into()).await.unwrap();
        let id = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap().note_id;
        let before = full(&pool, id).await;

        let moved = notes.move_note(id, reading.id).await.unwrap();
        assert_eq!((moved.session_title.as_str(), moved.title.as_str()), ("Reading", "Attention (2)"));
        assert_eq!(placed(&pool).await, [row("Reading", None, "Attention"), row("Reading", Some("Captures"), "Attention (2)")]);
        assert!(notes.inbox().await.unwrap().is_empty());
        let after = full(&pool, id).await;
        // not an edit: the card's Undo still removes the note for good
        assert_eq!(after.4, before.4);
        // the folder made for it in the first session is gone
        let folders: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM folders").fetch_one(&*pool).await.unwrap();
        assert_eq!(folders, 1);

        assert_eq!(notes.put_back(id, &moved.from).await.unwrap(), "Attention");
        assert_eq!(placed(&pool).await, [row("Reading", None, "Attention"), row("Thesis", Some("Captures"), "Attention")]);
        assert_eq!(notes.inbox().await.unwrap().len(), 1);
        assert_eq!(full(&pool, id).await.4, before.4);
        let folders: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM folders").fetch_one(&*pool).await.unwrap();
        assert_eq!(folders, 1);
    }

    #[tokio::test]
    async fn a_note_of_the_user_goes_to_the_top_and_back_to_its_folder() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        folder(&pool, "Methods", thesis.id).await;
        let id = notes.create(Some(thesis.id), None, None, "Mine".into(), "x".into(), "concept".into()).await.unwrap().id;
        sqlx::query("UPDATE notes SET folder_id = 'Methods' WHERE id = ?").bind(id.to_string()).execute(&*pool).await.unwrap();
        let before = full(&pool, id).await;

        let moved = notes.move_note(id, reading.id).await.unwrap();
        assert_eq!(placed(&pool).await, [row("Reading", None, "Mine")]);
        notes.put_back(id, &moved.from).await.unwrap();
        assert_eq!(full(&pool, id).await, before);
    }

    #[tokio::test]
    async fn undo_works_when_the_old_place_changed() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        folder(&pool, "Methods", thesis.id).await;
        let id = notes.create(Some(thesis.id), None, None, "Mine".into(), "x".into(), "concept".into()).await.unwrap().id;
        sqlx::query("UPDATE notes SET folder_id = 'Methods' WHERE id = ?").bind(id.to_string()).execute(&*pool).await.unwrap();
        let moved = notes.move_note(id, reading.id).await.unwrap();

        // the folder is gone and the title is taken
        sqlx::query("DELETE FROM folders").execute(&*pool).await.unwrap();
        notes.create(Some(thesis.id), None, None, "Mine".into(), "new".into(), "concept".into()).await.unwrap();
        assert_eq!(notes.put_back(id, &moved.from).await.unwrap(), "Mine (2)");
        assert_eq!(placed(&pool).await, [row("Thesis", None, "Mine (2)"), row("Thesis", None, "Mine")]);

        // the session is gone: the note stays where it is
        let moved = notes.move_note(id, reading.id).await.unwrap();
        sessions.delete(thesis.id).await.unwrap();
        assert!(matches!(notes.put_back(id, &moved.from).await, Err(DatabaseError::SessionNotFound { .. })));
        assert!(placed(&pool).await.contains(&row("Reading", None, "Mine (2)")));
    }

    #[tokio::test]
    async fn moving_to_its_own_session_only_sorts_the_note() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let id = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap().note_id;
        let before = full(&pool, id).await;
        let moved = notes.move_note(id, thesis.id).await.unwrap();
        assert_eq!(placed(&pool).await, [row("Thesis", Some("Captures"), "Attention")]);
        assert!(notes.inbox().await.unwrap().is_empty());
        assert_eq!(notes.put_back(id, &moved.from).await.unwrap(), "Attention");
        assert_eq!(full(&pool, id).await, before);
    }

    #[tokio::test]
    async fn a_note_or_session_that_is_gone_is_reported() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let id = notes.save_capture(Some(thesis.id), "Attention", "> a").await.unwrap().note_id;
        assert!(matches!(notes.move_note(id, Uuid::new_v4()).await, Err(DatabaseError::SessionNotFound { .. })));
        assert_eq!(placed(&pool).await, [row("Thesis", Some("Captures"), "Attention")]);
        assert_eq!(notes.inbox().await.unwrap().len(), 1);
        assert!(matches!(notes.move_note(Uuid::new_v4(), thesis.id).await, Err(DatabaseError::NoteNotFound { .. })));
    }
}
