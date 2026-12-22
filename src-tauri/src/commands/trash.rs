use crate::database::repositories::TrashItem;
use crate::database::{Database, trash};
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
    let days = trash::load_config(&data_dir(app)?).auto_empty_days;
    db.trash_items()
        .purge_expired(Utc::now(), days)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_trashed_item(db: State<'_, Database>, id: String) -> Result<bool, String> {
    let uuid = Uuid::parse_str(&id).map_err(|e| e.to_string())?;
    db.trash_items().delete_forever(uuid).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn empty_trash(db: State<'_, Database>) -> Result<u64, String> {
    db.trash_items().empty().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_trash_settings(app: AppHandle) -> Result<trash::TrashConfig, String> {
    Ok(trash::load_config(&data_dir(&app)?))
}

#[tauri::command]
pub async fn update_trash_settings(app: AppHandle, config: trash::TrashConfig) -> Result<(), String> {
    trash::save_config(&data_dir(&app)?, &config).map_err(|e| format!("{e:#}"))
}
