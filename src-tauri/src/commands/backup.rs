use crate::database::{Database, backup};
use crate::documents::storage::data_dir;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_backup_settings(app: AppHandle) -> Result<backup::BackupStatus, String> {
    Ok(backup::status(&data_dir(&app)?))
}

#[tauri::command]
pub async fn update_backup_settings(
    app: AppHandle,
    db: State<'_, Database>,
    config: backup::BackupConfig,
) -> Result<backup::BackupStatus, String> {
    let today = chrono::Local::now().date_naive();
    backup::update(db.pool(), &data_dir(&app)?, config, today)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn back_up_now(app: AppHandle, db: State<'_, Database>) -> Result<String, String> {
    let now = chrono::Local::now().naive_local();
    backup::manual_copy(db.pool(), &data_dir(&app)?, now)
        .await
        .map(|path| path.display().to_string())
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn open_backup_folder(app: AppHandle) -> Result<(), String> {
    let dir = backup::current_folder(&data_dir(&app)?).map_err(|e| format!("{e:#}"))?;
    tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())
}
