//! The Inbox: quick-saved notes of every session, until the user has decided where each one belongs.

use std::collections::HashMap;

use chrono::Utc;
use serde::Serialize;
use uuid::Uuid;

use super::{DatabaseError, DbResult, NoteRepository};
use crate::core::capture::{preview, Preview};

const QUICK_NOTE_CHARS: usize = 400;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct InboxItem {
    pub id: String,
    pub title: String,
    pub note_type: String,
    /// The start of the passage as plain text, or of a quick note as Markdown.
    pub text: String,
    pub source: Option<String>,
    pub session_id: Option<String>,
    pub session_title: Option<String>,
    pub saved_at: String,
    /// Older notes with the very same passage. They are not items of their own.
    pub copies: Vec<String>,
}

impl NoteRepository {
    /// Newest first.
    pub async fn inbox(&self) -> DbResult<Vec<InboxItem>> {
        let rows: Vec<InboxRow> = sqlx::query_as(
            "SELECT n.id, n.title, n.note_type, n.content, n.capture_source, n.session_id, s.title AS session_title,
                    n.created_at AS saved_at
             FROM notes n LEFT JOIN research_sessions s ON s.id = n.session_id
             WHERE n.note_type IN ('capture', 'quick-capture') AND n.sorted_at IS NULL
             ORDER BY n.created_at DESC, n.rowid DESC",
        )
        .fetch_all(&*self.pool)
        .await?;
        Ok(fold_copies(rows))
    }

    /// Takes a note out of the Inbox and leaves it where it is.
    pub async fn keep(&self, id: Uuid) -> DbResult<()> {
        self.set_sorted_at(id, Some(Utc::now().to_rfc3339())).await
    }

    /// Undo of `keep`.
    pub async fn back_to_inbox(&self, id: Uuid) -> DbResult<()> {
        self.set_sorted_at(id, None).await
    }

    /// `updated_at` stays: this is not an edit.
    async fn set_sorted_at(&self, id: Uuid, sorted_at: Option<String>) -> DbResult<()> {
        let result = sqlx::query("UPDATE notes SET sorted_at = ? WHERE id = ?")
            .bind(sorted_at)
            .bind(id.to_string())
            .execute(&*self.pool)
            .await?;
        if result.rows_affected() == 0 {
            return Err(DatabaseError::NoteNotFound { id: id.to_string() });
        }
        Ok(())
    }
}

/// Compares whole notes, so one with the user's own words added stands alone. Spaces do not count:
/// two apps can put other ones between the same words.
fn fold_copies(rows: Vec<InboxRow>) -> Vec<InboxItem> {
    let mut items: Vec<InboxItem> = Vec::with_capacity(rows.len());
    let mut newest: HashMap<(Option<String>, String), usize> = HashMap::new();
    for row in rows {
        if row.note_type == "capture" {
            let key = (row.session_id.clone(), row.content.split_whitespace().collect::<String>());
            if let Some(&at) = newest.get(&key) {
                items[at].copies.push(row.id);
                continue;
            }
            newest.insert(key, items.len());
        }
        items.push(row.into());
    }
    items
}

#[derive(sqlx::FromRow)]
struct InboxRow {
    id: String,
    title: String,
    note_type: String,
    content: String,
    capture_source: Option<String>,
    session_id: Option<String>,
    session_title: Option<String>,
    saved_at: String,
}

impl From<InboxRow> for InboxItem {
    fn from(row: InboxRow) -> Self {
        let Preview { text, source } = if row.note_type == "capture" {
            preview(&row.content, row.capture_source.as_deref())
        } else {
            Preview { text: row.content.chars().take(QUICK_NOTE_CHARS).collect(), source: None }
        };
        Self {
            id: row.id,
            title: row.title,
            note_type: row.note_type,
            text,
            source,
            session_id: row.session_id,
            session_title: row.session_title,
            saved_at: row.saved_at,
            copies: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use sqlx::sqlite::SqlitePoolOptions;
    use sqlx::SqlitePool;

    use super::super::SessionRepository;
    use super::*;
    use crate::core::capture::{note_content, Source, SourceNote};

    async fn setup() -> (Arc<SqlitePool>, NoteRepository, SessionRepository) {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        (pool.clone(), NoteRepository::new(pool.clone()), SessionRepository::new(pool))
    }

    async fn titles(notes: &NoteRepository) -> Vec<String> {
        notes.inbox().await.unwrap().into_iter().map(|item| item.title).collect()
    }

    async fn updated_at(pool: &SqlitePool, id: Uuid) -> String {
        sqlx::query_scalar("SELECT updated_at FROM notes WHERE id = ?").bind(id.to_string()).fetch_one(pool).await.unwrap()
    }

    #[tokio::test]
    async fn quick_saved_notes_of_every_session_wait_in_the_inbox() {
        let (_pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        let source = Source::new("chrome.exe", "Paper - Google Chrome");
        notes.save_capture(Some(thesis.id), "One", &note_content("One.", &source, "")).await.unwrap();
        notes.create(Some(reading.id), None, None, "Mine".into(), "typed".into(), "concept".into()).await.unwrap();
        notes.create(Some(reading.id), None, None, "Quick".into(), "# Call\n\n- Ann".into(), "quick-capture".into()).await.unwrap();
        let page = SourceNote { title: "Page".into(), heading: "Page · Edge".into() };
        notes.collect_passage(Some(reading.id), &page, "> two").await.unwrap();

        let items = notes.inbox().await.unwrap();
        let shown: Vec<_> = items
            .iter()
            .map(|i| (i.title.as_str(), i.text.as_str(), i.source.as_deref(), i.session_title.as_deref().unwrap()))
            .collect();
        assert_eq!(
            shown,
            [
                ("Page", "two", Some("Page · Edge"), "Reading"),
                ("Quick", "# Call\n\n- Ann", None, "Reading"),
                ("One", "One.", Some("Paper · Chrome"), "Thesis"),
            ]
        );
    }

    #[tokio::test]
    async fn a_kept_note_leaves_the_inbox_and_can_come_back() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let one = notes.save_capture(Some(thesis.id), "One", "> 1").await.unwrap().note_id;
        notes.save_capture(Some(thesis.id), "Two", "> 2").await.unwrap();
        let before = updated_at(&pool, one).await;

        notes.keep(one).await.unwrap();
        assert_eq!(titles(&notes).await, ["Two"]);
        // not an edit: the card's Undo still removes the note for good
        assert_eq!(updated_at(&pool, one).await, before);
        // editing it later does not bring it back
        notes.update(one, "One".into(), "> 1\n\nmine".into()).await.unwrap();
        assert_eq!(titles(&notes).await, ["Two"]);

        notes.back_to_inbox(one).await.unwrap();
        assert_eq!(titles(&notes).await, ["Two", "One"]);
    }

    #[tokio::test]
    async fn a_passage_saved_again_is_one_item_with_its_older_copies() {
        let (_pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap().id;
        let reading = sessions.create("Reading".into(), None).await.unwrap().id;
        let save = async |session: Uuid, title: &str, content: &str| {
            notes.save_capture(Some(session), title, content).await.unwrap().note_id.to_string()
        };
        let oldest = save(thesis, "A", "> one two\n\nPage · Edge").await;
        let other_source = save(thesis, "B", "> one two\n\nPage · Chrome").await;
        // apps put other spaces between the same words
        let older = save(thesis, "C", "> one  two\n\nPage · Edge").await;
        let own_words = save(thesis, "D", "> one two\n\nPage · Edge\n\nmy own words").await;
        let other_session = save(reading, "E", "> one two\n\nPage · Edge").await;
        let newest = save(thesis, "F", "> one two\n\nPage · Edge").await;
        // the list shows only the start of these
        let long = "word ".repeat(200);
        let long_one = save(thesis, "G", &format!("> {long}end\n\nPage · Edge")).await;
        let long_two = save(thesis, "H", &format!("> {long}another end\n\nPage · Edge")).await;
        for title in ["Untitled", "Untitled 2"] {
            notes.create(Some(thesis), None, None, title.into(), String::new(), "quick-capture".into()).await.unwrap();
        }

        let items = notes.inbox().await.unwrap();
        let shown: Vec<_> = items[2..].iter().map(|item| (item.id.clone(), item.copies.clone())).collect();
        assert_eq!(items[..2].iter().map(|item| item.copies.len()).sum::<usize>(), 0);
        assert_eq!(
            shown,
            [
                (long_two, vec![]),
                (long_one, vec![]),
                (newest, vec![older, oldest]),
                (other_session, vec![]),
                (own_words, vec![]),
                (other_source, vec![]),
            ]
        );
    }

    #[tokio::test]
    async fn a_note_that_is_gone_is_reported() {
        let (_pool, notes, _sessions) = setup().await;
        assert!(matches!(notes.keep(Uuid::new_v4()).await, Err(DatabaseError::NoteNotFound { .. })));
        assert!(matches!(notes.back_to_inbox(Uuid::new_v4()).await, Err(DatabaseError::NoteNotFound { .. })));
    }

    #[tokio::test]
    async fn the_trash_remembers_whether_a_note_was_sorted() {
        let (pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let kept = notes.save_capture(Some(thesis.id), "Kept", "> 1").await.unwrap().note_id;
        let waiting = notes.save_capture(Some(thesis.id), "Waiting", "> 2").await.unwrap().note_id;
        notes.keep(kept).await.unwrap();
        for id in [kept, waiting] {
            notes.delete(id).await.unwrap();
        }
        assert!(titles(&notes).await.is_empty());
        for id in [kept, waiting] {
            notes.restore(id).await.unwrap();
        }
        assert_eq!(titles(&notes).await, ["Waiting"]);

        // put in the trash by a version that did not know the column
        notes.delete(kept).await.unwrap();
        sqlx::query("UPDATE trash SET payload = json_remove(payload, '$.note.sorted_at')").execute(&*pool).await.unwrap();
        notes.restore(kept).await.unwrap();
        assert_eq!(titles(&notes).await, ["Waiting", "Kept"]);
    }

    #[tokio::test]
    async fn another_passage_does_not_bring_a_sorted_note_back() {
        let (_pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let page = SourceNote { title: "Page".into(), heading: "Page · Edge".into() };
        let id = notes.collect_passage(Some(thesis.id), &page, "> one").await.unwrap().saved.note_id;
        assert_eq!(titles(&notes).await, ["Page"]);
        notes.keep(id).await.unwrap();
        notes.collect_passage(Some(thesis.id), &page, "> two").await.unwrap();
        assert!(titles(&notes).await.is_empty());
    }

    #[tokio::test]
    async fn picking_a_session_on_the_card_sorts_the_note() {
        let (_pool, notes, sessions) = setup().await;
        let thesis = sessions.create("Thesis".into(), None).await.unwrap();
        let reading = sessions.create("Reading".into(), None).await.unwrap();
        let page = SourceNote { title: "Page".into(), heading: "Page · Edge".into() };
        let id = notes.collect_passage(Some(thesis.id), &page, "> one").await.unwrap().saved.note_id;
        notes.move_passage(id, reading.id, &page, "> one").await.unwrap();
        assert!(titles(&notes).await.is_empty());

        // a note that was already waiting there still waits
        let other = SourceNote { title: "Other".into(), heading: "Other · Edge".into() };
        notes.collect_passage(Some(reading.id), &other, "> old").await.unwrap();
        let id = notes.collect_passage(Some(thesis.id), &other, "> new").await.unwrap().saved.note_id;
        notes.move_passage(id, reading.id, &other, "> new").await.unwrap();
        assert_eq!(titles(&notes).await, ["Other"]);
    }
}
