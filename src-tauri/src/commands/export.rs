use crate::core::file_name::markdown_file_name;
use crate::database::Database;
use crate::database::bundle::{Parts, read_bundle};
use crate::documents::import::backfill_hashes;
use crate::documents::export_bundle::{ExportFile, ExportFolder, ExportPdf, write_bundle};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

/// What `open_last_export` shows: the webview never names a path.
#[derive(Default)]
pub struct LastExport(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
pub struct Exported {
    path: String,
    missing_pdfs: usize,
}

/// The path is picked here so the webview never names a file to write.
#[tauri::command]
pub async fn export_note_markdown(
    window: tauri::Window,
    title: String,
    content: String,
) -> Result<Option<String>, String> {
    let path = save_markdown(&window, &title, content).await?;
    Ok(path.map(|p| p.display().to_string()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportScope {
    /// Without one, the whole library
    session_id: Option<String>,
    notes: bool,
    highlights: bool,
}

/// Asks where, then writes one Markdown file, or a new folder when there is more than that.
/// Only a folder can be imported again: it also gets the data the Markdown cannot hold.
#[tauri::command]
pub async fn export_bundle(
    window: tauri::Window,
    database: State<'_, Database>,
    last: State<'_, LastExport>,
    name: String,
    mut files: Vec<ExportFile>,
    document_ids: Vec<String>,
    scope: ExportScope,
) -> Result<Option<Exported>, String> {
    let is_single = document_ids.is_empty() && matches!(files.as_slice(), [ExportFile { folder: ExportFolder::Root, .. }]);
    let (path, missing_pdfs) = if is_single {
        let Some(path) = save_markdown(&window, &name, files.remove(0).content).await? else {
            return Ok(None);
        };
        (path, 0)
    } else {
        let mut pdfs = Vec::new();
        let mut gone = 0;
        for id in &document_ids {
            let id = uuid::Uuid::parse_str(id).map_err(|e| e.to_string())?;
            match database.documents().find_by_id(id).await.map_err(|e| e.to_string())? {
                Some(doc) => pdfs.push(ExportPdf { title: without_pdf(&doc.title).to_string(), source: PathBuf::from(doc.file_path) }),
                None => gone += 1,
            }
        }
        let Some(picked) = window.dialog().file().set_parent(&window).blocking_pick_folder() else {
            return Ok(None);
        };
        let parent = picked.into_path().map_err(|e| e.to_string())?;
        let parts = Parts { notes: scope.notes, highlights: scope.highlights, papers: !document_ids.is_empty() };
        // a paper without a hash could not be recognised later
        backfill_hashes(&database).await;
        let data = read_bundle(database.pool(), scope.session_id.as_deref(), parts).await.map_err(|e| e.to_string())?;
        let written = tauri::async_runtime::spawn_blocking(move || write_bundle(&parent, &name, &files, &pdfs, &data))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| format!("Could not export: {e}"))?;
        (written.path, written.missing_pdfs + gone)
    };
    let shown = path.display().to_string();
    *last.0.lock().map_err(|e| e.to_string())? = Some(path);
    Ok(Some(Exported { path: shown, missing_pdfs }))
}

#[tauri::command]
pub async fn open_last_export(last: State<'_, LastExport>) -> Result<(), String> {
    let path = last.0.lock().map_err(|e| e.to_string())?.clone().ok_or("Nothing exported yet")?;
    if path.is_dir() {
        tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
    } else {
        tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
    }
}

/// Bytes the PDFs take, without those no longer on disk.
#[tauri::command]
pub async fn get_documents_size(database: State<'_, Database>, document_ids: Vec<String>) -> Result<u64, String> {
    let mut total = 0;
    for id in &document_ids {
        let id = uuid::Uuid::parse_str(id).map_err(|e| e.to_string())?;
        if let Some(doc) = database.documents().find_by_id(id).await.map_err(|e| e.to_string())? {
            total += tokio::fs::metadata(&doc.file_path).await.map(|m| m.len()).unwrap_or(0);
        }
    }
    Ok(total)
}

fn without_pdf(title: &str) -> &str {
    match title.len().checked_sub(4).and_then(|at| title.split_at_checked(at)) {
        Some((stem, end)) if end.eq_ignore_ascii_case(".pdf") => stem,
        _ => title,
    }
}

async fn save_markdown(window: &tauri::Window, title: &str, content: String) -> Result<Option<PathBuf>, String> {
    let picked = window
        .dialog()
        .file()
        .set_parent(window)
        .set_file_name(markdown_file_name(title))
        .add_filter("Markdown", &["md"])
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    tokio::fs::write(&path, content)
        .await
        .map_err(|e| format!("Could not write {}: {e}", path.display()))?;
    Ok(Some(path))
}

#[cfg(test)]
mod tests {
    use super::without_pdf;

    #[test]
    fn drops_the_extension_only() {
        assert_eq!(without_pdf("bert.PDF"), "bert");
        assert_eq!(without_pdf("peerj.1715"), "peerj.1715");
        assert_eq!(without_pdf("ghi chú"), "ghi chú");
        assert_eq!(without_pdf("a"), "a");
    }
}
