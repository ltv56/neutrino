use crate::database::repositories::TrashItem;
use crate::database::{Database, trash};
use crate::documents::import::remove_managed_files;
use crate::documents::storage::data_dir;
use chrono::Utc;
use tauri::{AppHandle, State};
use uuid::Uuid;

/// Purges first: an app left in the tray can run for weeks.
#[tauri::command]
pub async fn list_trash(app: AppHandle, db: State<'_, Database>) -> Result<Vec<TrashItem>, String> {
    purge(&db, &app).await?;
    db.trash_items().list().await.map_err(|e| e.to_string())
}

pub async fn purge(db: &Database, app: &AppHandle) -> Result<(), String> {
    let dir = data_dir(app)?;
    let days = trash::load_config(&dir).auto_empty_days;
    let gone = db.trash_items()
        .purge_expired(Utc::now(), days)
        .await
        .map_err(|e| e.to_string())?;
    remove_managed_files(&dir.join("documents"), &gone.files);
    Ok(())
}

#[tauri::command]
pub async fn delete_trashed_item(app: AppHandle, db: State<'_, Database>, id: String) -> Result<bool, String> {
    let uuid = Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    let docs_dir = data_dir(&app)?.join("documents");
    let gone = db.trash_items().delete_forever(uuid).await.map_err(|e| e.to_string())?;
    remove_managed_files(&docs_dir, &gone.files);
    Ok(gone.items > 0)
}

#[tauri::command]
pub async fn empty_trash(app: AppHandle, db: State<'_, Database>) -> Result<u64, String> {
    let docs_dir = data_dir(&app)?.join("documents");
    let gone = db.trash_items().empty().await.map_err(|e| e.to_string())?;
    remove_managed_files(&docs_dir, &gone.files);
    Ok(gone.items)
}

#[tauri::command]
pub async fn get_trash_settings(app: AppHandle) -> Result<trash::TrashConfig, String> {
    Ok(trash::load_config(&data_dir(&app)?))
}

#[tauri::command]
pub async fn update_trash_settings(app: AppHandle, config: trash::TrashConfig) -> Result<(), String> {
    trash::save_config(&data_dir(&app)?, &config).map_err(|e| format!("{e:#}"))
}
