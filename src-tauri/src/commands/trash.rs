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
    db.notes().list_trash().await.map_err(|e| e.to_string())
}

pub async fn purge(db: &Database, app: &AppHandle) -> Result<(), String> {
    let days = trash::load_config(&data_dir(app)?).auto_empty_days;
    db.notes()
        .purge_expired(Utc::now(), days)
        .await
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_trashed_note(db: State<'_, Database>, note_id: String) -> Result<bool, String> {
    let uuid = Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;
    db.notes().delete_forever(uuid).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn empty_trash(db: State<'_, Database>) -> Result<u64, String> {
    db.notes().empty_trash().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_trash_settings(app: AppHandle) -> Result<trash::TrashConfig, String> {
    Ok(trash::load_config(&data_dir(&app)?))
}

#[tauri::command]
pub async fn update_trash_settings(app: AppHandle, config: trash::TrashConfig) -> Result<(), String> {
    trash::save_config(&data_dir(&app)?, &config).map_err(|e| format!("{e:#}"))
}
