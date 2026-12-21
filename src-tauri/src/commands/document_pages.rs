use crate::database::repositories::{DocumentScope, PageHit, PageText};
use crate::database::Database;

#[tauri::command]
pub async fn save_document_pages(
    database: tauri::State<'_, Database>,
    document_id: String,
    pages: Vec<PageText>,
) -> Result<(), String> {
    let id = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    let page_refs: Vec<(u32, &str)> = pages
        .iter()
        .map(|p| (p.page_number, p.text.as_str()))
        .collect();
    let identifiers = crate::core::identifiers::extract_from_pages(&page_refs);

    let page_map: std::collections::HashMap<u32, String> = pages
        .iter()
        .map(|p| (p.page_number, p.text.clone()))
        .collect();

    database
        .document_pages()
        .replace_pages(id, pages)
        .await
        .map_err(|e| e.to_string())?;

    if identifiers.doi.is_some() || identifiers.arxiv_id.is_some() {
        if let Err(e) = database
            .documents()
            .set_identifiers(id, identifiers.doi.as_deref(), identifiers.arxiv_id.as_deref())
            .await
        {
            log::warn!("[DocumentPages] could not store identifiers: {}", e);
        }
    }

    // Backfill text anchors for highlights created before this PDF's pages were indexed
    if let Ok(unanchored) = database.reading_events().list_unanchored_highlights(id).await {
        if !unanchored.is_empty() {
            let doc_hash = database.documents().get_doc_hash(id).await.ok().flatten();
            for (hl_id, page_num, quote) in unanchored {
                if let Some(page_text) = page_map.get(&page_num) {
                    if let Some(anchor) = crate::core::anchor::make_anchor_from_quote(page_num, page_text, &quote) {
                        if let Err(e) = database
                            .reading_events()
                            .set_anchor(hl_id, &anchor, doc_hash.as_deref())
                            .await
                        {
                            log::warn!("[DocumentPages] could not backfill anchor {}: {}", hl_id, e);
                        }
                    }
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn get_document_page(
    database: tauri::State<'_, Database>,
    document_id: String,
    page_number: u32,
) -> Result<Option<PageText>, String> {
    let id = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    database.document_pages()
        .get_page(id, page_number)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
// mirrors the palette filter syntax one-to-one
#[allow(clippy::too_many_arguments)]
pub async fn search_document_pages(
    database: tauri::State<'_, Database>,
    query: String,
    limit: Option<u32>,
    path_filter: Option<String>,
    path_negate: Option<bool>,
    type_filter: Option<String>,
    type_negate: Option<bool>,
    in_filter: Option<String>,
    in_negate: Option<bool>,
    current_session_id: Option<String>,
) -> Result<Vec<PageHit>, String> {
    let current_session_id = match current_session_id {
        Some(id) => Some(uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?),
        None => None,
    };
    let scope = DocumentScope {
        path: path_filter.as_deref(),
        path_negate: path_negate.unwrap_or(false),
        type_: type_filter.as_deref(),
        type_negate: type_negate.unwrap_or(false),
        location: in_filter.as_deref(),
        location_negate: in_negate.unwrap_or(false),
        current_session_id,
    };
    database.document_pages()
        .search(&query, scope, limit.unwrap_or(20).min(100))
        .await
        .map_err(|e| e.to_string())
}
