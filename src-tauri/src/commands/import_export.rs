use crate::database::bundle::{MergeReport, OnDifferent};
use crate::database::{Database, backup};
use crate::documents::import_bundle::{open_export, preview_import, run_import};
use crate::documents::storage::data_dir;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// The folder picked last: the webview never names a path.
#[derive(Default)]
pub struct PickedExport(Mutex<Option<PathBuf>>);

impl PickedExport {
    fn folder(&self) -> Result<PathBuf, String> {
        self.0.lock().map_err(|e| e.to_string())?.clone().ok_or_else(|| "Select a folder first".into())
    }
}

#[derive(Serialize)]
pub struct ImportPreview {
    name: String,
    exported_at: String,
    report: MergeReport,
}

/// Asks for an export folder. False when that is cancelled.
#[tauri::command]
pub async fn pick_export(window: tauri::Window, picked: State<'_, PickedExport>) -> Result<bool, String> {
    let Some(folder) = window.dialog().file().set_parent(&window).blocking_pick_folder() else {
        return Ok(false);
    };
    *picked.0.lock().map_err(|e| e.to_string())? = Some(folder.into_path().map_err(|e| e.to_string())?);
    Ok(true)
}

/// What importing the picked folder would do. Nothing is written.
/// Apart from the pick: hashing many PDFs takes a while and the window has to show it.
#[tauri::command]
pub async fn preview_picked_export(
    database: State<'_, Database>,
    picked: State<'_, PickedExport>,
) -> Result<ImportPreview, String> {
    let folder = picked.folder()?;
    let export = open_export(&folder).await?;
    let report = preview_import(&database, &export).await?;
    let name = folder.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(ImportPreview { name, exported_at: export.bundle.exported_at, report })
}

/// Imports the picked folder, after a copy of the database.
#[tauri::command]
pub async fn import_picked_export(
    app: AppHandle,
    database: State<'_, Database>,
    picked: State<'_, PickedExport>,
    on_different: OnDifferent,
) -> Result<MergeReport, String> {
    let folder = picked.folder()?;
    let export = open_export(&folder).await?;
    let dir = data_dir(&app)?;
    backup::copy_before_import(database.pool(), &dir, chrono::Local::now().naive_local())
        .await
        .map_err(|e| format!("Nothing was imported, the backup before it failed: {e:#}"))?;
    let report = run_import(&database, &dir.join("documents"), &export, on_different).await?;
    // it holds a note's old text and would save that over an imported one
    if let Some(floating) = app.get_webview_window("floating-note") {
        let _ = floating.reload();
    }
    Ok(report)
}
