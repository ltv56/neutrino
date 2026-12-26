use super::{DbResult, DatabaseError};
use super::super::models::*;
use chrono::{DateTime, Utc};
use sqlx::SqlitePool;
use std::sync::Arc;
use uuid::Uuid;

#[derive(Clone)]
pub struct ReadingEventRepository {
    pub(super) pool: Arc<SqlitePool>,
}

impl ReadingEventRepository {
    pub fn new(pool: Arc<SqlitePool>) -> Self {
        Self { pool }
    }

    // one column per argument
    #[allow(clippy::too_many_arguments)]
    pub async fn create(
        &self,
        document_id: Uuid,
        event_type: String,
        page_number: i32,
        position_data: Option<String>,
        content: Option<String>,
        note: Option<String>,
        metadata: Option<String>,
        session_id: Option<Uuid>,
    ) -> DbResult<ReadingEvent> {
        let event_id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        let event_id_str = event_id.to_string();
        let document_id_str = document_id.to_string();
        let page_number_i64 = page_number as i64;

        // Runtime query: the offline macro cache would need regenerating for the new column
        sqlx::query(
            r#"
            INSERT INTO reading_events (id, document_id, event_type, page_number, position_data, content, note, metadata, session_id, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            "#,
        )
        .bind(&event_id_str)
        .bind(&document_id_str)
        .bind(&event_type)
        .bind(page_number_i64)
        .bind(&position_data)
        .bind(&content)
        .bind(&note)
        .bind(&metadata)
        .bind(session_id.map(|s| s.to_string()))
        .bind(&now_str)
        .bind(&now_str)
        .execute(&*self.pool)
        .await?;

        Ok(ReadingEvent {
            id: event_id,
            document_id,
            event_type,
            page_number,
            position_data,
            content,
            note,
            metadata,
            linked_note_id: None,
            session_id,
            created_at: now,
            updated_at: now,
        })
    }

    pub async fn set_anchor(
        &self,
        id: Uuid,
        anchor: &crate::core::anchor::Anchor,
        doc_hash: Option<&str>,
    ) -> DbResult<()> {
        let json = serde_json::to_string(anchor)
            .map_err(|e| DatabaseError::validation_error("anchor_json", e.to_string()))?;
        sqlx::query("UPDATE reading_events SET anchor_json = ?, doc_hash = COALESCE(?, doc_hash) WHERE id = ?")
            .bind(json)
            .bind(doc_hash)
            .bind(id.to_string())
            .execute(&*self.pool)
            .await?;
        Ok(())
    }

    pub async fn find_highlight(&self, id: Uuid) -> DbResult<Option<ReadingEvent>> {
        let rows = sqlx::query_as::<_, ReadingEventRow>(
            "SELECT id, document_id, event_type, page_number, position_data, content, note, metadata, linked_note_id, session_id, created_at, updated_at
             FROM reading_events WHERE id = ? AND event_type = 'highlight'",
        )
        .bind(id.to_string())
        .fetch_all(&*self.pool)
        .await?;
        Ok(self.parse_reading_event_rows(rows)?.pop())
    }

    pub async fn get_anchor(
        &self,
        id: Uuid,
    ) -> DbResult<Option<crate::core::anchor::Anchor>> {
        let row: Option<(Option<String>,)> =
            sqlx::query_as("SELECT anchor_json FROM reading_events WHERE id = ?")
                .bind(id.to_string())
                .fetch_optional(&*self.pool)
                .await?;
        let Some((Some(json),)) = row else {
            return Ok(None);
        };
        let anchor = serde_json::from_str(&json)
            .map_err(|e| DatabaseError::validation_error("anchor_json", e.to_string()))?;
        Ok(Some(anchor))
    }

    pub async fn list_anchored_by_document(
        &self,
        document_id: Uuid,
    ) -> DbResult<Vec<(Uuid, crate::core::anchor::Anchor, Option<String>)>> {
        let rows: Vec<(String, String, Option<String>)> = sqlx::query_as(
            "SELECT id, anchor_json, doc_hash FROM reading_events
             WHERE document_id = ? AND event_type = 'highlight' AND anchor_json IS NOT NULL
             ORDER BY page_number ASC, created_at ASC",
        )
        .bind(document_id.to_string())
        .fetch_all(&*self.pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for (id_str, json, doc_hash) in rows {
            let id = Uuid::parse_str(&id_str)
                .map_err(|_| DatabaseError::InvalidUuid { value: id_str })?;
            let anchor: crate::core::anchor::Anchor = serde_json::from_str(&json)
                .map_err(|e| DatabaseError::validation_error("anchor_json", e.to_string()))?;
            out.push((id, anchor, doc_hash));
        }
        Ok(out)
    }

    // Highlights created before page text was indexed: (id, page_number, content)
    pub async fn list_unanchored_highlights(
        &self,
        document_id: Uuid,
    ) -> DbResult<Vec<(Uuid, u32, String)>> {
        let rows: Vec<(String, i64, String)> = sqlx::query_as(
            "SELECT id, page_number, content FROM reading_events
             WHERE document_id = ? AND event_type = 'highlight'
               AND anchor_json IS NULL AND content IS NOT NULL AND TRIM(content) != '' AND page_number >= 1",
        )
        .bind(document_id.to_string())
        .fetch_all(&*self.pool)
        .await?;

        let mut out = Vec::with_capacity(rows.len());
        for (id_str, page, content) in rows {
            let id = Uuid::parse_str(&id_str)
                .map_err(|_| DatabaseError::InvalidUuid { value: id_str })?;
            out.push((id, page as u32, content));
        }
        Ok(out)
    }

    pub async fn find_by_document_and_page(
        &self,
        document_id: Uuid,
        page_number: i32,
    ) -> DbResult<Vec<ReadingEvent>> {
        let document_id_str = document_id.to_string();
        let page_number_i64 = page_number as i64;

        let rows = sqlx::query_as::<_, ReadingEventRow>(
            "SELECT id, document_id, event_type, page_number, position_data, content, note, metadata, linked_note_id, session_id, created_at, updated_at
             FROM reading_events WHERE document_id = ? AND page_number = ? ORDER BY created_at ASC",
        )
        .bind(document_id_str)
        .bind(page_number_i64)
        .fetch_all(&*self.pool)
        .await?;

        self.parse_reading_event_rows(rows)
    }

    /// In reading order. What has no place in the text (a figure, a page not read yet) ends its page.
    pub async fn find_by_document(&self, document_id: Uuid) -> DbResult<Vec<ReadingEvent>> {
        let document_id_str = document_id.to_string();

        let rows = sqlx::query_as::<_, ReadingEventRow>(
            "SELECT id, document_id, event_type, page_number, position_data, content, note, metadata, linked_note_id, session_id, created_at, updated_at
             FROM reading_events WHERE document_id = ?
             ORDER BY page_number ASC,
                      CASE WHEN json_valid(anchor_json) THEN json_extract(anchor_json, '$.start') END ASC NULLS LAST,
                      created_at ASC",
        )
        .bind(document_id_str)
        .fetch_all(&*self.pool)
        .await?;

        self.parse_reading_event_rows(rows)
    }

    pub async fn update_note(&self, id: Uuid, note: String) -> DbResult<()> {
        let now_str = Utc::now().to_rfc3339();
        let id_str = id.to_string();

        let result = sqlx::query!(
            "UPDATE reading_events SET note = ?, updated_at = ? WHERE id = ?",
            note,
            now_str,
            id_str
        )
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::InternalError {
                message: format!("Reading event not found: {}", id),
            });
        }

        Ok(())
    }

    /// A comment-only anchor is drawn without a fill, so it has no color to change.
    pub async fn update_color(&self, id: Uuid, color: &str) -> DbResult<()> {
        let result = sqlx::query(
            "UPDATE reading_events SET metadata = json_set(COALESCE(metadata, '{}'), '$.color', ?), updated_at = ?
             WHERE id = ? AND event_type = 'highlight' AND json_extract(metadata, '$.kind') IS NULL",
        )
        .bind(color)
        .bind(Utc::now().to_rfc3339())
        .bind(id.to_string())
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::InternalError {
                message: format!("Highlight not found: {}", id),
            });
        }

        Ok(())
    }

    pub async fn delete(&self, id: Uuid) -> DbResult<bool> {
        let id_str = id.to_string();
        let result = sqlx::query!("DELETE FROM reading_events WHERE id = ?", id_str)
            .execute(&*self.pool)
            .await?;

        Ok(result.rows_affected() > 0)
    }

    pub async fn link_to_note(&self, id: Uuid, note_id: Uuid) -> DbResult<()> {
        let now_str = Utc::now().to_rfc3339();
        let id_str = id.to_string();
        let note_id_str = note_id.to_string();

        let result = sqlx::query!(
            "UPDATE reading_events SET linked_note_id = ?, updated_at = ? WHERE id = ?",
            note_id_str,
            now_str,
            id_str
        )
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::InternalError {
                message: format!("Reading event not found: {}", id),
            });
        }

        Ok(())
    }

    pub async fn unlink_note(&self, id: Uuid) -> DbResult<()> {
        let now_str = Utc::now().to_rfc3339();
        let id_str = id.to_string();

        let result = sqlx::query!(
            "UPDATE reading_events SET linked_note_id = NULL, updated_at = ? WHERE id = ?",
            now_str,
            id_str
        )
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::InternalError {
                message: format!("Reading event not found: {}", id),
            });
        }

        Ok(())
    }

    pub async fn get_by_linked_note(&self, note_id: Uuid) -> DbResult<Vec<ReadingEvent>> {
        let note_id_str = note_id.to_string();

        let rows = sqlx::query_as::<_, ReadingEventRow>(
            r#"
            SELECT id, document_id, event_type, page_number, position_data, content, note, metadata, linked_note_id, session_id, created_at, updated_at
            FROM reading_events
            WHERE linked_note_id = ? AND event_type = 'highlight'
              AND document_id IN (SELECT id FROM live_documents)
            ORDER BY created_at DESC
            "#,
        )
        .bind(note_id_str)
        .fetch_all(&*self.pool)
        .await?;

        self.parse_reading_event_rows(rows)
    }

    pub async fn get_recent_by_session(
        &self,
        session_id: Uuid,
        event_type: &str,
        limit: i64,
    ) -> DbResult<Vec<ReadingEvent>> {
        let session_id_str = session_id.to_string();

        let rows = sqlx::query_as::<_, ReadingEventRow>(
            r#"
            SELECT DISTINCT re.id, re.document_id, re.event_type, re.page_number,
                   re.position_data, re.content, re.note, re.metadata, re.linked_note_id, re.session_id,
                   re.created_at, re.updated_at
            FROM reading_events re
            INNER JOIN session_documents sd ON re.document_id = sd.document_id
            INNER JOIN live_documents d ON d.id = re.document_id
            WHERE sd.session_id = ? AND re.event_type = ?
            ORDER BY re.created_at DESC
            LIMIT ?
            "#,
        )
        .bind(session_id_str)
        .bind(event_type)
        .bind(limit)
        .fetch_all(&*self.pool)
        .await?;

        self.parse_reading_event_rows(rows)
    }

    // Helper to parse SQLite datetime format "YYYY-MM-DD HH:MM:SS" to UTC
    fn parse_sqlite_datetime(&self, datetime_str: &str) -> DbResult<DateTime<Utc>> {
        use chrono::NaiveDateTime;

        // Try RFC3339 first (for new records)
        if let Ok(dt) = DateTime::parse_from_rfc3339(datetime_str) {
            return Ok(dt.with_timezone(&Utc));
        }

        // Parse SQLite format "YYYY-MM-DD HH:MM:SS"
        NaiveDateTime::parse_from_str(datetime_str, "%Y-%m-%d %H:%M:%S")
            .map(|naive| DateTime::<Utc>::from_naive_utc_and_offset(naive, Utc))
            .map_err(|_| DatabaseError::InvalidDateTime {
                value: datetime_str.to_string(),
            })
    }

    fn parse_reading_event_rows(&self, rows: Vec<ReadingEventRow>) -> DbResult<Vec<ReadingEvent>> {
        let mut events = Vec::new();
        for row in rows {
            let event_id = row.id.as_ref().ok_or_else(|| DatabaseError::InvalidUuid {
                value: "null".to_string(),
            })?;
            let document_id = row
                .document_id
                .as_ref()
                .ok_or_else(|| DatabaseError::InvalidUuid {
                    value: "null".to_string(),
                })?;
            let created_at_str =
                row.created_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;
            let updated_at_str =
                row.updated_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;

            let linked_note_id = row.linked_note_id
                .as_ref()
                .and_then(|s| Uuid::parse_str(s).ok());

            let event = ReadingEvent {
                id: Uuid::parse_str(event_id).map_err(|_| DatabaseError::InvalidUuid {
                    value: event_id.clone(),
                })?,
                document_id: Uuid::parse_str(document_id).map_err(|_| {
                    DatabaseError::InvalidUuid {
                        value: document_id.clone(),
                    }
                })?,
                event_type: row.event_type.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing event_type".to_string(),
                })?,
                page_number: row.page_number.unwrap_or(0) as i32,
                position_data: row.position_data,
                content: row.content,
                note: row.note,
                metadata: row.metadata,
                linked_note_id,
                session_id: row.session_id.as_deref().and_then(|s| Uuid::parse_str(s).ok()),
                created_at: self.parse_sqlite_datetime(created_at_str)?,
                updated_at: self.parse_sqlite_datetime(updated_at_str)?,
            };
            events.push(event);
        }

        Ok(events)
    }
}

// Row structs so SQLx maps types correctly: all TEXT fields are Option<String>
#[derive(Debug, sqlx::FromRow)]
struct ReadingEventRow {
    pub id: Option<String>,
    pub document_id: Option<String>,
    pub event_type: Option<String>,
    pub page_number: Option<i64>,
    pub position_data: Option<String>,
    pub content: Option<String>,
    pub note: Option<String>,
    pub metadata: Option<String>,
    pub linked_note_id: Option<String>,
    pub session_id: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}


#[cfg(test)]
mod session_tests {
    use super::*;
    use crate::database::repositories::{DocumentRepository, SessionRepository};
    use sqlx::sqlite::SqlitePoolOptions;

    async fn setup() -> (Arc<SqlitePool>, ReadingEventRepository, Uuid, Uuid) {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        let doc = DocumentRepository::new(pool.clone())
            .create_with_metadata("Paper".into(), "a.pdf".into(), "pdf".into(), None)
            .await
            .unwrap();
        let session = SessionRepository::new(pool.clone()).create("S".into(), None).await.unwrap();
        (pool.clone(), ReadingEventRepository::new(pool), doc.id, session.id)
    }

    async fn highlight(repo: &ReadingEventRepository, doc: Uuid, session: Option<Uuid>) -> ReadingEvent {
        repo.create(doc, "highlight".into(), 1, None, Some("text".into()), None, None, session)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn create_with_session_reads_back() {
        let (_pool, repo, doc, session) = setup().await;
        let created = highlight(&repo, doc, Some(session)).await;
        assert_eq!(created.session_id, Some(session));

        let by_page = repo.find_by_document_and_page(doc, 1).await.unwrap();
        assert_eq!(by_page[0].session_id, Some(session));
        let by_doc = repo.find_by_document(doc).await.unwrap();
        assert_eq!(by_doc[0].session_id, Some(session));
    }

    #[tokio::test]
    async fn create_without_session_is_null() {
        let (_pool, repo, doc, _session) = setup().await;
        let created = highlight(&repo, doc, None).await;
        assert_eq!(created.session_id, None);
        assert_eq!(repo.find_by_document(doc).await.unwrap()[0].session_id, None);
    }

    #[tokio::test]
    async fn deleting_session_keeps_highlight_with_null_session() {
        let (pool, repo, doc, session) = setup().await;
        let created = highlight(&repo, doc, Some(session)).await;

        sqlx::query("DELETE FROM research_sessions WHERE id = ?")
            .bind(session.to_string())
            .execute(&*pool)
            .await
            .unwrap();

        let rows = repo.find_by_document_and_page(doc, 1).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, created.id);
        assert_eq!(rows[0].session_id, None);
    }

    #[tokio::test]
    async fn rows_without_session_column_value_read_as_none() {
        let (pool, repo, doc, _session) = setup().await;
        sqlx::query(
            "INSERT INTO reading_events (id, document_id, event_type, page_number, created_at, updated_at)
             VALUES (?, ?, 'highlight', 1, '2024-01-01 00:00:00', '2024-01-01 00:00:00')",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(doc.to_string())
        .execute(&*pool)
        .await
        .unwrap();

        let rows = repo.find_by_document(doc).await.unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].session_id, None);
    }

    #[tokio::test]
    async fn highlight_lookup_needs_no_anchor_and_is_none_after_delete() {
        let (pool, repo, doc, _session) = setup().await;
        let created = highlight(&repo, doc, None).await;
        let found = repo.find_highlight(created.id).await.unwrap().unwrap();
        assert_eq!(found.content.as_deref(), Some("text"));

        sqlx::query("DELETE FROM reading_events WHERE id = ?")
            .bind(created.id.to_string())
            .execute(&*pool)
            .await
            .unwrap();
        assert!(repo.find_highlight(created.id).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn a_document_lists_its_highlights_in_reading_order() {
        let (pool, repo, doc, _session) = setup().await;
        let page_text = "left column first, then the right column";
        let mark = async |quote: &str, page: i32| {
            let made = repo
                .create(doc, "highlight".into(), page, None, Some(quote.into()), None, None, None)
                .await
                .unwrap();
            if let Some(anchor) = crate::core::anchor::make_anchor_from_quote(page as u32, page_text, quote) {
                repo.set_anchor(made.id, &anchor, None).await.unwrap();
            }
            made.id
        };
        // made out of order, as a reader who comes back to a page does
        let next_page = mark("left", 2).await;
        let figure = mark("not in the text", 1).await;
        let right = mark("right", 1).await;
        let left = mark("left", 1).await;
        let broken = mark("first", 1).await;
        sqlx::query("UPDATE reading_events SET anchor_json = '{' WHERE id = ?")
            .bind(broken.to_string())
            .execute(&*pool)
            .await
            .unwrap();

        let ids: Vec<Uuid> = repo.find_by_document(doc).await.unwrap().iter().map(|h| h.id).collect();
        // no place in the text: after the others of the page, oldest first
        assert_eq!(ids, vec![left, right, figure, broken, next_page]);
    }

    #[tokio::test]
    async fn anchor_roundtrip_and_unanchored_list() {
        let (_pool, repo, doc, _session) = setup().await;
        let created = highlight(&repo, doc, None).await;
        assert_eq!(repo.get_anchor(created.id).await.unwrap(), None);
        assert_eq!(repo.list_unanchored_highlights(doc).await.unwrap().len(), 1);

        let anchor = crate::core::anchor::make_anchor(1, "some text here", 5, 9).unwrap();
        repo.set_anchor(created.id, &anchor, Some("hash123")).await.unwrap();

        assert_eq!(repo.get_anchor(created.id).await.unwrap(), Some(anchor.clone()));
        assert!(repo.list_unanchored_highlights(doc).await.unwrap().is_empty());

        let anchored = repo.list_anchored_by_document(doc).await.unwrap();
        assert_eq!(anchored, vec![(created.id, anchor, Some("hash123".to_string()))]);
    }
}
