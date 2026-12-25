use crate::database::bundle::{MergeReport, OnDifferent};
use crate::database::{Database, backup};
use crate::documents::import_bundle::{open_export, preview_import, run_import};
use crate::documents::storage::data_dir;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

/// The folder the preview was made of: the webview never names a path.
#[derive(Default)]
pub struct PickedExport(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
pub struct ImportPreview {
    name: String,
    exported_at: String,
    report: MergeReport,
}

/// Asks for an export folder and tells what importing it would do. Nothing is written.
#[tauri::command]
pub async fn pick_export(
    window: tauri::Window,
    database: State<'_, Database>,
    picked: State<'_, PickedExport>,
) -> Result<Option<ImportPreview>, String> {
    let Some(folder) = window.dialog().file().set_parent(&window).blocking_pick_folder() else {
        return Ok(None);
    };
    let folder = folder.into_path().map_err(|e| e.to_string())?;
    let export = open_export(&folder).await?;
    let report = preview_import(&database, &export).await?;
    let name = folder.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    *picked.0.lock().map_err(|e| e.to_string())? = Some(folder);
    Ok(Some(ImportPreview { name, exported_at: export.bundle.exported_at, report }))
}

/// Imports the folder of the last preview, after a copy of the database.
#[tauri::command]
pub async fn import_picked_export(
    app: AppHandle,
    database: State<'_, Database>,
    picked: State<'_, PickedExport>,
    on_different: OnDifferent,
) -> Result<MergeReport, String> {
    let folder = picked.0.lock().map_err(|e| e.to_string())?.clone().ok_or("Choose an export first")?;
    let export = open_export(&folder).await?;
    let dir = data_dir(&app)?;
    backup::copy_before_import(database.pool(), &dir, chrono::Local::now().naive_local())
        .await
        .map_err(|e| format!("Nothing was imported, the backup before it failed: {e:#}"))?;
    run_import(&database, &dir.join("documents"), &export, on_different).await
}
