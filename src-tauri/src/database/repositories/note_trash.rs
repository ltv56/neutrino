use super::session::unique_name;
use super::{DatabaseError, DbResult, NoteRepository, SessionRepository};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{Sqlite, Transaction};
use uuid::Uuid;

#[derive(Serialize, Deserialize, sqlx::FromRow)]
struct NoteSnapshot {
    id: String,
    session_id: Option<String>,
    document_id: Option<String>,
    folder_id: Option<String>,
    title: String,
    content: String,
    note_type: String,
    position: Option<String>,
    tags: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize, Deserialize, sqlx::FromRow)]
struct LinkSnapshot {
    id: String,
    source_note_id: String,
    target_note_id: Option<String>,
    target_document_id: Option<String>,
    source_position: Option<String>,
    target_position: Option<String>,
    link_type: String,
    link_text: String,
    resolved: bool,
    context: Option<String>,
    created_at: String,
    updated_at: String,
    source_updated_at: String,
}

#[derive(Serialize, Deserialize, sqlx::FromRow)]
struct ConceptLinkSnapshot {
    id: String,
    concept_id: String,
    document_id: Option<String>,
    position: Option<String>,
    relationship: String,
    confidence: Option<f64>,
    created_at: String,
}

#[derive(Serialize, Deserialize)]
struct TrashedNote {
    note: NoteSnapshot,
    links: Vec<LinkSnapshot>,
    concept_links: Vec<ConceptLinkSnapshot>,
    highlight_ids: Vec<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct TrashItem {
    pub id: String,
    pub title: String,
    pub deleted_at: String,
    pub session_title: Option<String>,
}

fn payload_error(e: serde_json::Error) -> DatabaseError {
    DatabaseError::InternalError { message: format!("Bad trash payload: {}", e) }
}

impl NoteRepository {
    /// Moves a note to the trash, with what the delete would cascade away.
    pub async fn delete(&self, id: Uuid) -> DbResult<bool> {
        let id_str = id.to_string();
        let mut tx = self.pool.begin().await?;

        let note: Option<NoteSnapshot> = sqlx::query_as(
            "SELECT id, session_id, document_id, folder_id, title, content, note_type, position, tags, created_at, updated_at
             FROM notes WHERE id = ?",
        )
        .bind(&id_str)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(note) = note else {
            return Ok(false);
        };

        let links = sqlx::query_as(
            "SELECT l.id, l.source_note_id, l.target_note_id, l.target_document_id, l.source_position, l.target_position,
                    l.link_type, l.link_text, l.resolved, l.context, l.created_at, l.updated_at,
                    n.updated_at AS source_updated_at
             FROM note_links l JOIN notes n ON n.id = l.source_note_id
             WHERE l.source_note_id = ?1 OR l.target_note_id = ?1",
        )
        .bind(&id_str)
        .fetch_all(&mut *tx)
        .await?;
        let concept_links = sqlx::query_as(
            "SELECT id, concept_id, document_id, position, relationship, confidence, created_at
             FROM concept_links WHERE note_id = ?",
        )
        .bind(&id_str)
        .fetch_all(&mut *tx)
        .await?;
        let highlight_ids = sqlx::query_scalar("SELECT id FROM reading_events WHERE linked_note_id = ?")
            .bind(&id_str)
            .fetch_all(&mut *tx)
            .await?;

        let title = note.title.clone();
        let payload = serde_json::to_string(&TrashedNote { note, links, concept_links, highlight_ids })
            .map_err(payload_error)?;
        sqlx::query("INSERT INTO trash (id, kind, title, payload, deleted_at) VALUES (?, 'note', ?, ?, ?)")
            .bind(&id_str)
            .bind(title)
            .bind(payload)
            .bind(Utc::now().to_rfc3339())
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM notes WHERE id = ?")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(true)
    }

    pub async fn list_trash(&self) -> DbResult<Vec<TrashItem>> {
        // json_extract fails the whole query on one broken payload.
        let items = sqlx::query_as(
            "SELECT t.id, t.title, t.deleted_at, s.title AS session_title
             FROM trash t
             LEFT JOIN research_sessions s
               ON s.id = CASE WHEN json_valid(t.payload) THEN json_extract(t.payload, '$.note.session_id') END
             ORDER BY datetime(t.deleted_at) DESC, t.rowid DESC",
        )
        .fetch_all(&*self.pool)
        .await?;
        Ok(items)
    }

    pub async fn delete_forever(&self, id: Uuid) -> DbResult<bool> {
        let done = sqlx::query("DELETE FROM trash WHERE id = ?")
            .bind(id.to_string())
            .execute(&*self.pool)
            .await?;
        Ok(done.rows_affected() > 0)
    }

    pub async fn empty_trash(&self) -> DbResult<u64> {
        let done = sqlx::query("DELETE FROM trash").execute(&*self.pool).await?;
        Ok(done.rows_affected())
    }

    /// Removes what has been in the trash for `days` or longer; `None` keeps everything.
    pub async fn purge_expired(&self, now: DateTime<Utc>, days: Option<u32>) -> DbResult<u64> {
        let Some(days) = days else {
            return Ok(0);
        };
        let done = sqlx::query("DELETE FROM trash WHERE datetime(deleted_at) <= datetime(?, ?)")
            .bind(now.to_rfc3339())
            .bind(format!("-{days} days"))
            .execute(&*self.pool)
            .await?;
        Ok(done.rows_affected())
    }

    pub async fn restore(&self, id: Uuid) -> DbResult<()> {
        let id_str = id.to_string();
        let mut tx = self.pool.begin().await?;

        let payload: Option<String> =
            sqlx::query_scalar("SELECT payload FROM trash WHERE id = ? AND kind = 'note'")
                .bind(&id_str)
                .fetch_optional(&mut *tx)
                .await?;
        let payload = payload.ok_or_else(|| DatabaseError::NoteNotFound { id: id_str.clone() })?;
        let trashed: TrashedNote = serde_json::from_str(&payload).map_err(payload_error)?;

        insert_note(&mut tx, &trashed.note).await?;
        // A note without a session is listed nowhere.
        SessionRepository::adopt_orphan_notes_in_tx(&mut tx).await?;
        for link in &trashed.links {
            insert_link(&mut tx, &id_str, link).await?;
        }
        for link in &trashed.concept_links {
            sqlx::query(
                "INSERT INTO concept_links (id, concept_id, document_id, note_id, position, relationship, confidence, created_at)
                 SELECT ?1, ?2, (SELECT id FROM documents WHERE id = ?3), ?4, ?5, ?6, ?7, ?8
                 WHERE EXISTS (SELECT 1 FROM concepts WHERE id = ?2)",
            )
            .bind(&link.id)
            .bind(&link.concept_id)
            .bind(&link.document_id)
            .bind(&id_str)
            .bind(&link.position)
            .bind(&link.relationship)
            .bind(link.confidence)
            .bind(&link.created_at)
            .execute(&mut *tx)
            .await?;
        }
        for highlight_id in &trashed.highlight_ids {
            sqlx::query("UPDATE reading_events SET linked_note_id = ? WHERE id = ? AND linked_note_id IS NULL")
                .bind(&id_str)
                .bind(highlight_id)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("DELETE FROM trash WHERE id = ?")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        let title: String = sqlx::query_scalar("SELECT title FROM notes WHERE id = ?")
            .bind(&id_str)
            .fetch_one(&mut *tx)
            .await?;

        tx.commit().await?;
        self.resolve_incoming_links(id, &title, &Utc::now().to_rfc3339()).await
    }
}

/// The session, folder or document may be gone, and the title may be taken again.
async fn insert_note(tx: &mut Transaction<'_, Sqlite>, note: &NoteSnapshot) -> DbResult<()> {
    let session_id: Option<String> = sqlx::query_scalar("SELECT id FROM research_sessions WHERE id = ?")
        .bind(&note.session_id)
        .fetch_optional(&mut **tx)
        .await?;
    let taken: Vec<String> = sqlx::query_scalar("SELECT title FROM notes WHERE session_id = ?")
        .bind(&session_id)
        .fetch_all(&mut **tx)
        .await?;
    let title = unique_name(&note.title, &taken.into_iter().collect());

    sqlx::query(
        "INSERT INTO notes (id, session_id, document_id, folder_id, title, content, note_type, position, tags, created_at, updated_at)
         VALUES (?1, ?2, (SELECT id FROM documents WHERE id = ?3),
                 (SELECT id FROM folders WHERE id = ?4 AND session_id IS ?2), ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
    )
    .bind(&note.id)
    .bind(&session_id)
    .bind(&note.document_id)
    .bind(&note.folder_id)
    .bind(title)
    .bind(&note.content)
    .bind(&note.note_type)
    .bind(&note.position)
    .bind(&note.tags)
    .bind(&note.created_at)
    .bind(&note.updated_at)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn insert_link(tx: &mut Transaction<'_, Sqlite>, restored: &str, link: &LinkSnapshot) -> DbResult<()> {
    if link.source_note_id != restored {
        let updated_at: Option<String> = sqlx::query_scalar("SELECT updated_at FROM notes WHERE id = ?")
            .bind(&link.source_note_id)
            .fetch_optional(&mut **tx)
            .await?;
        // A source saved since has rebuilt its links from its new text: only point them back.
        if updated_at.is_some_and(|at| at != link.source_updated_at) {
            sqlx::query(
                "UPDATE note_links SET target_note_id = ?, target_document_id = NULL, resolved = 1
                 WHERE source_note_id = ? AND LOWER(link_text) = LOWER(?)",
            )
            .bind(restored)
            .bind(&link.source_note_id)
            .bind(&link.link_text)
            .execute(&mut **tx)
            .await?;
            return Ok(());
        }
    }
    // A missing target keeps the link unresolved; a missing source drops it (its own snapshot has it).
    sqlx::query(
        "INSERT INTO note_links (id, source_note_id, target_note_id, target_document_id, source_position,
                                 target_position, link_type, link_text, resolved, context, created_at, updated_at)
         SELECT ?1, ?2, t.note_id, t.doc_id, ?5, ?6, ?7, ?8, ?9 AND (t.note_id IS NOT NULL OR t.doc_id IS NOT NULL), ?10, ?11, ?12
         FROM (SELECT (SELECT id FROM notes WHERE id = ?3) AS note_id,
                      (SELECT id FROM documents WHERE id = ?4) AS doc_id) AS t
         WHERE EXISTS (SELECT 1 FROM notes WHERE id = ?2)",
    )
    .bind(&link.id)
    .bind(&link.source_note_id)
    .bind(&link.target_note_id)
    .bind(&link.target_document_id)
    .bind(&link.source_position)
    .bind(&link.target_position)
    .bind(&link.link_type)
    .bind(&link.link_text)
    .bind(link.resolved)
    .bind(&link.context)
    .bind(&link.created_at)
    .bind(&link.updated_at)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
