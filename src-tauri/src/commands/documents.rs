use crate::database::{Database, models};
use crate::documents::{import::{self, ImportResult, OnTrashed}, storage};

#[tauri::command]
pub async fn create_document(
    database: tauri::State<'_, Database>,
    title: String,
    file_path: String,
    content_type: String,
    metadata: Option<String>,
) -> Result<models::Document, String> {
    let document = database.documents()
        .create_with_metadata(title, file_path, content_type, metadata)
        .await
        .map_err(|e| e.to_string())?;

    // the hash is for anchors; a failure here must not block the import
    let path = document.file_path.clone();
    let hash = tauri::async_runtime::spawn_blocking(move || {
        std::fs::File::open(&path).and_then(|mut f| crate::core::hash::sha256_hex(&mut f))
    })
    .await;
    match hash {
        Ok(Ok(h)) => {
            if let Err(e) = database.documents().set_doc_hash(document.id, &h).await {
                log::warn!("[Documents] could not store hash: {}", e);
            }
        }
        Ok(Err(e)) => log::warn!("[Documents] could not hash {}: {}", document.file_path, e),
        Err(e) => log::warn!("[Documents] hash task failed: {}", e),
    }

    Ok(document)
}

#[tauri::command]
pub async fn get_document_hash(
    database: tauri::State<'_, Database>,
    document_id: String,
) -> Result<Option<String>, String> {
    let id = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    database.documents().get_doc_hash(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_document_identifiers(
    database: tauri::State<'_, Database>,
    document_id: String,
) -> Result<crate::core::identifiers::DocumentIdentifiers, String> {
    let id = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    database.documents().get_identifiers(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_papers(
    database: tauri::State<'_, Database>,
) -> Result<Vec<crate::database::repositories::Paper>, String> {
    database.documents().papers().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_paper_title(
    database: tauri::State<'_, Database>,
    document_id: String,
    title: String,
) -> Result<(), String> {
    let id = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    database.documents().set_paper_title(id, &title).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_paper_references(
    database: tauri::State<'_, Database>,
    document_id: String,
    references: Vec<crate::database::repositories::PaperReference>,
) -> Result<(), String> {
    let id = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    database.paper_references().replace(id, references).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn find_citing_papers(
    database: tauri::State<'_, Database>,
    document_id: String,
    keys: Vec<String>,
) -> Result<Vec<crate::database::repositories::CitingPaper>, String> {
    let id = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;
    database.paper_references().citing(id, &keys).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn find_document_by_identifier(
    database: tauri::State<'_, Database>,
    doi: Option<String>,
    arxiv_id: Option<String>,
) -> Result<Option<models::Document>, String> {
    if let Some(raw_doi) = doi.as_deref().and_then(crate::core::identifiers::extract_doi) {
        if let Some(doc) = database
            .documents()
            .find_by_doi(&raw_doi)
            .await
            .map_err(|e| e.to_string())?
        {
            return Ok(Some(doc));
        }
    }
    if let Some(raw_arxiv) = arxiv_id
        .as_deref()
        .and_then(crate::core::identifiers::normalize_arxiv_id)
    {
        return database
            .documents()
            .find_by_arxiv_id(&raw_arxiv)
            .await
            .map_err(|e| e.to_string());
    }
    Ok(None)
}

#[tauri::command]
pub async fn import_document(
    app: tauri::AppHandle,
    database: tauri::State<'_, Database>,
    source_path: String,
    session_id: Option<String>,
    on_trashed: Option<OnTrashed>,
) -> Result<ImportResult, String> {
    let docs_dir = storage::data_dir(&app)?.join("documents");
    let session_id = session_id
        .map(|s| uuid::Uuid::parse_str(&s).map_err(|e| e.to_string()))
        .transpose()?;
    let source = std::path::Path::new(&source_path);
    import::import_pdf(&database, &docs_dir, source, session_id, on_trashed).await
}

#[tauri::command]
pub async fn delete_all_documents(
    database: tauri::State<'_, Database>,
) -> Result<u64, String> {
    database.documents()
        .delete_all()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_document(
    database: tauri::State<'_, Database>,
    id: String,
) -> Result<bool, String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    database.documents()
        .trash(uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn restore_document(
    database: tauri::State<'_, Database>,
    id: String,
) -> Result<(), String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    database.documents()
        .restore(uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_all_documents(
    database: tauri::State<'_, Database>,
) -> Result<Vec<models::Document>, String> {
    database.documents()
        .find_all()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_document_by_id(
    database: tauri::State<'_, Database>,
    id: String,
) -> Result<Option<models::Document>, String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    database.documents()
        .find_by_id(uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_documents_by_session(
    database: tauri::State<'_, Database>,
    session_id: String,
) -> Result<Vec<models::Document>, String> {
    let uuid = uuid::Uuid::parse_str(&session_id).map_err(|e| e.to_string())?;
    database.session_documents()
        .find_documents_by_session(uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_document_reading_progress(
    database: tauri::State<'_, Database>,
    id: String,
    progress: i32,
) -> Result<(), String> {
    let uuid = uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    database.documents()
        .update_reading_progress(uuid, progress)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn search_documents(
    database: tauri::State<'_, Database>,
    query: String,
) -> Result<Vec<models::Document>, String> {
    database.documents()
        .search(&query)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
// IPC arguments are named after the JS call
#[allow(clippy::too_many_arguments)]
pub async fn search_documents_with_context(
    database: tauri::State<'_, Database>,
    query: String,
    file_filter: Option<String>,
    file_negate: Option<bool>,
    path_filter: Option<String>,
    path_negate: Option<bool>,
    type_filter: Option<String>,
    type_negate: Option<bool>,
    in_filter: Option<String>,
    in_negate: Option<bool>,
    current_session_id: Option<String>,
) -> Result<Vec<models::DocumentSearchResult>, String> {
    let current_session_uuid = match current_session_id {
        Some(id) => Some(uuid::Uuid::parse_str(&id).map_err(|e| e.to_string())?),
        None => None,
    };

    database.documents()
        .search_with_session_context(
            &query,
            file_filter.as_deref(),
            file_negate.unwrap_or(false),
            path_filter.as_deref(),
            path_negate.unwrap_or(false),
            type_filter.as_deref(),
            type_negate.unwrap_or(false),
            in_filter.as_deref(),
            in_negate.unwrap_or(false),
            current_session_uuid,
        )
        .await
        .map_err(|e| e.to_string())
}

// Session-Document relationship commands
#[tauri::command]
pub async fn add_document_to_session(
    database: tauri::State<'_, Database>,
    session_id: String,
    document_id: String,
    notes: Option<String>,
) -> Result<models::SessionDocument, String> {
    let session_uuid = uuid::Uuid::parse_str(&session_id).map_err(|e| e.to_string())?;
    let document_uuid = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;

    database.session_documents()
        .add_to_session(session_uuid, document_uuid, notes)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn remove_document_from_session(
    database: tauri::State<'_, Database>,
    session_id: String,
    document_id: String,
) -> Result<bool, String> {
    let session_uuid = uuid::Uuid::parse_str(&session_id).map_err(|e| e.to_string())?;
    let document_uuid = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;

    database.session_documents()
        .remove_from_session(session_uuid, document_uuid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_session_document_notes(
    database: tauri::State<'_, Database>,
    session_id: String,
    document_id: String,
    notes: Option<String>,
) -> Result<bool, String> {
    let session_uuid = uuid::Uuid::parse_str(&session_id).map_err(|e| e.to_string())?;
    let document_uuid = uuid::Uuid::parse_str(&document_id).map_err(|e| e.to_string())?;

    database.session_documents()
        .update_notes(session_uuid, document_uuid, notes)
        .await
        .map_err(|e| e.to_string())
}
