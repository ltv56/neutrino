use tauri::State;
use uuid::Uuid;

use crate::database::repositories::InboxItem;
use crate::database::Database;

#[tauri::command]
pub async fn get_inbox(database: State<'_, Database>) -> Result<Vec<InboxItem>, String> {
    database.notes().inbox().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn keep_note(database: State<'_, Database>, note_id: String) -> Result<(), String> {
    let id = Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;
    database.notes().keep(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn return_note_to_inbox(database: State<'_, Database>, note_id: String) -> Result<(), String> {
    let id = Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;
    database.notes().back_to_inbox(id).await.map_err(|e| e.to_string())
}
