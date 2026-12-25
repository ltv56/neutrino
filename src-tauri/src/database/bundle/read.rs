use super::{Bundle, FORMAT, VERSION};
use crate::database::repositories::DbResult;
use chrono::Utc;
use sqlx::SqlitePool;

/// What the user ticked. What is left out of the Markdown is left out here too.
#[derive(Debug, Clone, Copy)]
pub struct Parts {
    pub notes: bool,
    pub highlights: bool,
    pub papers: bool,
}

/// One session, or the whole library without one. Nothing in the Trash is included.
pub async fn read_bundle(pool: &SqlitePool, session: Option<&str>, parts: Parts) -> DbResult<Bundle> {
    // one read transaction, so a save in between cannot split the picture
    let mut tx = pool.begin().await?;
    let sessions = sqlx::query_as(
        "SELECT id, title, goal, phase, created_at, updated_at FROM research_sessions
         WHERE ?1 IS NULL OR id = ?1 ORDER BY created_at, id",
    )
    .bind(session)
    .fetch_all(&mut *tx)
    .await?;

    let (mut folders, mut notes, mut note_links) = (Vec::new(), Vec::new(), Vec::new());
    if parts.notes {
        folders = sqlx::query_as(
            "SELECT id, name, parent_folder_id, session_id, created_at, updated_at FROM folders
             WHERE ?1 IS NULL OR session_id = ?1 ORDER BY created_at, id",
        )
        .bind(session)
        .fetch_all(&mut *tx)
        .await?;
        notes = sqlx::query_as(
            "SELECT id, session_id, document_id, folder_id, title, content, note_type, position, tags,
                    capture_source, sorted_at, created_at, updated_at
             FROM notes WHERE ?1 IS NULL OR session_id = ?1 ORDER BY created_at, id",
        )
        .bind(session)
        .fetch_all(&mut *tx)
        .await?;
        note_links = sqlx::query_as(
            "SELECT l.id, l.source_note_id, l.target_note_id, l.target_document_id, l.source_position, l.target_position,
                    l.link_type, l.link_text, l.context, l.created_at, l.updated_at
             FROM note_links l JOIN notes n ON n.id = l.source_note_id
             WHERE ?1 IS NULL OR n.session_id = ?1 ORDER BY l.created_at, l.id",
        )
        .bind(session)
        .fetch_all(&mut *tx)
        .await?;
    }

    let (mut papers, mut session_papers) = (Vec::new(), Vec::new());
    if parts.papers || parts.highlights {
        papers = sqlx::query_as(
            "SELECT id, title, metadata, COALESCE(reading_progress, 0) AS reading_progress, doc_hash, doi, arxiv_id,
                    paper_title, created_at, updated_at
             FROM live_documents
             WHERE ?1 IS NULL OR id IN (SELECT document_id FROM session_documents WHERE session_id = ?1)
             ORDER BY created_at, id",
        )
        .bind(session)
        .fetch_all(&mut *tx)
        .await?;
        session_papers = sqlx::query_as(
            "SELECT session_id, document_id, added_at, notes FROM session_documents
             WHERE (?1 IS NULL OR session_id = ?1) AND document_id IN (SELECT id FROM live_documents)
             ORDER BY added_at, session_id, document_id",
        )
        .bind(session)
        .fetch_all(&mut *tx)
        .await?;
    }

    let mut highlights = Vec::new();
    if parts.highlights {
        // of a session: its own marks and those that belong to none
        highlights = sqlx::query_as(
            "SELECT id, document_id, session_id, linked_note_id, page_number, position_data, content, note, metadata,
                    anchor_json, doc_hash, created_at, updated_at
             FROM reading_events
             WHERE event_type = 'highlight' AND document_id IN (SELECT id FROM live_documents)
               AND (?1 IS NULL OR ((session_id IS NULL OR session_id = ?1)
                    AND document_id IN (SELECT document_id FROM session_documents WHERE session_id = ?1)))
             ORDER BY created_at, id",
        )
        .bind(session)
        .fetch_all(&mut *tx)
        .await?;
    }

    Ok(Bundle {
        format: FORMAT.into(),
        version: VERSION,
        exported_at: Utc::now().to_rfc3339(),
        sessions,
        folders,
        papers,
        session_papers,
        notes,
        highlights,
        note_links,
    })
}
