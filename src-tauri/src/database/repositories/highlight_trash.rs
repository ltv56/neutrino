use super::{DatabaseError, DbResult, ReadingEventRepository};
use crate::database::models::ReadingEvent;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Serialize, Deserialize, sqlx::FromRow)]
struct HighlightSnapshot {
    id: String,
    document_id: String,
    event_type: String,
    page_number: i64,
    position_data: Option<String>,
    content: Option<String>,
    note: Option<String>,
    metadata: Option<String>,
    linked_note_id: Option<String>,
    session_id: Option<String>,
    anchor_json: Option<String>,
    doc_hash: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize, Deserialize)]
struct TrashedHighlight {
    highlight: HighlightSnapshot,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Removal {
    Trashed,
    Deleted,
    Missing,
}

const TITLE_CHARS: usize = 200;

fn payload_error(e: serde_json::Error) -> DatabaseError {
    DatabaseError::InternalError { message: format!("Bad trash payload: {}", e) }
}

fn is_figure(position_data: Option<&str>) -> bool {
    position_data
        .and_then(|p| serde_json::from_str::<serde_json::Value>(p).ok())
        .is_some_and(|p| p.get("area").is_some())
}

fn trash_title(highlight: &HighlightSnapshot) -> String {
    let text = [&highlight.content, &highlight.note]
        .into_iter()
        .flatten()
        .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
        .find(|t| !t.is_empty())
        .unwrap_or_else(|| match is_figure(highlight.position_data.as_deref()) {
            true => "Figure".into(),
            false => "Highlight".into(),
        });
    text.chars().take(TITLE_CHARS).collect()
}

impl ReadingEventRepository {
    /// Only a highlight carrying the user's own work (comment or note link) is worth keeping.
    pub async fn trash(&self, id: Uuid) -> DbResult<Removal> {
        let id_str = id.to_string();
        let mut tx = self.pool.begin().await?;

        let highlight: Option<HighlightSnapshot> = sqlx::query_as(
            "SELECT id, document_id, event_type, page_number, position_data, content, note, metadata,
                    linked_note_id, session_id, anchor_json, doc_hash, created_at, updated_at
             FROM reading_events WHERE id = ?",
        )
        .bind(&id_str)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(highlight) = highlight else {
            return Ok(Removal::Missing);
        };

        let commented = highlight.note.as_deref().is_some_and(|n| !n.trim().is_empty());
        let removal = if commented || highlight.linked_note_id.is_some() {
            let title = trash_title(&highlight);
            let payload = serde_json::to_string(&TrashedHighlight { highlight }).map_err(payload_error)?;
            sqlx::query("INSERT INTO trash (id, kind, title, payload, deleted_at) VALUES (?, 'highlight', ?, ?, ?)")
                .bind(&id_str)
                .bind(title)
                .bind(payload)
                .bind(Utc::now().to_rfc3339())
                .execute(&mut *tx)
                .await?;
            Removal::Trashed
        } else {
            Removal::Deleted
        };
        sqlx::query("DELETE FROM reading_events WHERE id = ?")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(removal)
    }

    pub async fn restore(&self, id: Uuid) -> DbResult<ReadingEvent> {
        let id_str = id.to_string();
        let mut tx = self.pool.begin().await?;

        let payload: Option<String> =
            sqlx::query_scalar("SELECT payload FROM trash WHERE id = ? AND kind = 'highlight'")
                .bind(&id_str)
                .fetch_optional(&mut *tx)
                .await?;
        let payload = payload.ok_or_else(|| DatabaseError::InternalError {
            message: "Highlight is no longer in the Trash".into(),
        })?;
        let TrashedHighlight { highlight: h } = serde_json::from_str(&payload).map_err(payload_error)?;

        let hidden: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM trash WHERE kind = 'document' AND id = ?)")
            .bind(&h.document_id)
            .fetch_one(&mut *tx)
            .await?;
        if hidden {
            return Err(DatabaseError::InternalError { message: "Restore the document first".into() });
        }

        let done = sqlx::query(
            "INSERT INTO reading_events (id, document_id, event_type, page_number, position_data, content, note, metadata,
                                         linked_note_id, session_id, anchor_json, doc_hash, created_at, updated_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, (SELECT id FROM notes WHERE id = ?9),
                    (SELECT id FROM research_sessions WHERE id = ?10), ?11, ?12, ?13, ?14
             WHERE EXISTS (SELECT 1 FROM documents WHERE id = ?2)",
        )
        .bind(&h.id)
        .bind(&h.document_id)
        .bind(&h.event_type)
        .bind(h.page_number)
        .bind(&h.position_data)
        .bind(&h.content)
        .bind(&h.note)
        .bind(&h.metadata)
        .bind(&h.linked_note_id)
        .bind(&h.session_id)
        .bind(&h.anchor_json)
        .bind(&h.doc_hash)
        .bind(&h.created_at)
        .bind(&h.updated_at)
        .execute(&mut *tx)
        .await?;
        if done.rows_affected() == 0 {
            return Err(DatabaseError::InternalError { message: "The document was deleted".into() });
        }
        // The linked note may be in the trash too: its own restore has to take the link back.
        if let Some(note_id) = &h.linked_note_id {
            sqlx::query(
                "UPDATE trash SET payload = json_insert(payload, '$.highlight_ids[#]', ?)
                 WHERE id = ? AND kind = 'note' AND json_valid(payload)",
            )
            .bind(&id_str)
            .bind(note_id)
            .execute(&mut *tx)
            .await?;
        }
        sqlx::query("DELETE FROM trash WHERE id = ?")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        self.find_highlight(id)
            .await?
            .ok_or_else(|| DatabaseError::InternalError { message: "Restored highlight not found".into() })
    }
}
