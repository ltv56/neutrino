use crate::core::anchor::{Anchor, ResolvedAnchor};
use crate::database::repositories::Removal;
use crate::database::{Database, models};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HighlightAnchorResolution {
    pub highlight_id: String,
    pub doc_hash: Option<String>,
    pub anchor: Anchor,
    pub resolution: ResolvedAnchor,
}

#[tauri::command]
// IPC arguments are named after the JS call
#[allow(clippy::too_many_arguments)]
pub async fn create_highlight(
    database: tauri::State<'_, Database>,
    document_id: String,
    page_number: i32,
    position_data: String,
    content: Option<String>,
    color: Option<String>,
    kind: Option<String>,
    session_id: Option<String>,
) -> Result<models::ReadingEvent, String> {
    let document_uuid = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    let session_uuid = session_id
        .map(|s| uuid::Uuid::parse_str(&s))
        .transpose()
        .map_err(|e| e.to_string())?;

    let metadata = crate::core::highlight_meta::build_highlight_metadata(color.as_deref(), kind.as_deref());

    let event = database.reading_events()
        .create(
            document_uuid,
            "highlight".to_string(),
            page_number,
            Some(position_data),
            content.clone(),
            None, // note starts as None
            metadata,
            session_uuid,
        )
        .await
        .map_err(|e| e.to_string())?;

    // Best-effort text anchor: failure or unindexed page never blocks highlight creation
    if let (Some(quote), Ok(page_u32)) = (content.as_deref(), u32::try_from(page_number))
        && page_u32 >= 1
        && let Ok(Some(page)) = database.document_pages().get_page(document_uuid, page_u32).await
        && let Some(anchor) = crate::core::anchor::make_anchor_from_quote(page_u32, &page.text, quote)
    {
        let doc_hash = database.documents().get_doc_hash(document_uuid).await.ok().flatten();
        if let Err(e) = database.reading_events().set_anchor(event.id, &anchor, doc_hash.as_deref()).await {
            log::warn!("[Highlights] could not store anchor: {}", e);
        }
    }

    Ok(event)
}

#[tauri::command]
pub async fn get_highlight(
    database: tauri::State<'_, Database>,
    highlight_id: String,
) -> Result<Option<models::ReadingEvent>, String> {
    let id = uuid::Uuid::parse_str(&highlight_id).map_err(|e| e.to_string())?;
    database.reading_events().find_highlight(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_highlight_anchor(
    database: tauri::State<'_, Database>,
    highlight_id: String,
) -> Result<Option<Anchor>, String> {
    let id = uuid::Uuid::parse_str(&highlight_id).map_err(|e| e.to_string())?;
    database.reading_events().get_anchor(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn resolve_document_anchors(
    database: tauri::State<'_, Database>,
    document_id: String,
) -> Result<Vec<HighlightAnchorResolution>, String> {
    let doc_uuid = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    let pages = database
        .document_pages()
        .get_all_pages(doc_uuid)
        .await
        .map_err(|e| e.to_string())?;
    let page_refs: Vec<(u32, &str)> = pages
        .iter()
        .map(|p| (p.page_number, p.text.as_str()))
        .collect();

    let anchored = database
        .reading_events()
        .list_anchored_by_document(doc_uuid)
        .await
        .map_err(|e| e.to_string())?;

    Ok(anchored
        .into_iter()
        .map(|(highlight_id, anchor, doc_hash)| {
            let resolution = crate::core::anchor::resolve_across_pages(&page_refs, &anchor);
            HighlightAnchorResolution {
                highlight_id: highlight_id.to_string(),
                doc_hash,
                anchor,
                resolution,
            }
        })
        .collect())
}

#[tauri::command]
pub async fn get_highlights_by_page(
    database: tauri::State<'_, Database>,
    document_id: String,
    page_number: i32,
) -> Result<Vec<models::ReadingEvent>, String> {
    let document_uuid = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;

    database.reading_events()
        .find_by_document_and_page(document_uuid, page_number)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_highlights_by_document(
    database: tauri::State<'_, Database>,
    document_id: String,
) -> Result<Vec<models::ReadingEvent>, String> {
    let document_uuid = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;

    database.reading_events()
        .find_by_document(document_uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_highlight_note(
    database: tauri::State<'_, Database>,
    id: String,
    note: String,
) -> Result<(), String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;

    database.reading_events()
        .update_note(uuid, note)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_highlight_color(
    database: tauri::State<'_, Database>,
    id: String,
    color: String,
) -> Result<(), String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;

    database.reading_events()
        .update_color(uuid, &color)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_highlight(
    database: tauri::State<'_, Database>,
    id: String,
    keep_in_trash: bool,
) -> Result<Removal, String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    let highlights = database.reading_events();

    if keep_in_trash {
        highlights.trash(uuid).await.map_err(|e| e.to_string())
    } else {
        let deleted = highlights.delete(uuid).await.map_err(|e| e.to_string())?;
        Ok(if deleted { Removal::Deleted } else { Removal::Missing })
    }
}

#[tauri::command]
pub async fn restore_highlight(
    database: tauri::State<'_, Database>,
    id: String,
) -> Result<models::ReadingEvent, String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    database.reading_events().restore(uuid).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_recent_highlights_by_session(
    database: tauri::State<'_, Database>,
    session_id: String,
    limit: i64,
) -> Result<Vec<models::ReadingEvent>, String> {
    let uuid = uuid::Uuid::parse_str(&session_id).map_err(|e| e.to_string())?;

    database.reading_events()
        .get_recent_by_session(uuid, "highlight", limit)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn link_highlight_to_note(
    database: tauri::State<'_, Database>,
    highlight_id: String,
    note_id: String,
) -> Result<(), String> {
    let highlight_uuid = uuid::Uuid::parse_str(&highlight_id).map_err(|e| e.to_string())?;
    let note_uuid = uuid::Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;

    database.reading_events()
        .link_to_note(highlight_uuid, note_uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn unlink_highlight_from_note(
    database: tauri::State<'_, Database>,
    highlight_id: String,
) -> Result<(), String> {
    let highlight_uuid = uuid::Uuid::parse_str(&highlight_id).map_err(|e| e.to_string())?;

    database.reading_events()
        .unlink_note(highlight_uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_highlights_by_linked_note(
    database: tauri::State<'_, Database>,
    note_id: String,
) -> Result<Vec<models::ReadingEvent>, String> {
    let note_uuid = uuid::Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;

    database.reading_events()
        .get_by_linked_note(note_uuid)
        .await
        .map_err(|e| e.to_string())
}
