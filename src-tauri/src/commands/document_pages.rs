use crate::database::repositories::{PageHit, PageText};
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
pub async fn search_document_pages(
    database: tauri::State<'_, Database>,
    query: String,
    limit: Option<u32>,
) -> Result<Vec<PageHit>, String> {
    database.document_pages()
        .search(&query, limit.unwrap_or(20).min(100))
        .await
        .map_err(|e| e.to_string())
}
