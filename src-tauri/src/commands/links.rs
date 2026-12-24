use crate::core::external_url::openable_url;

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let url = openable_url(&url).ok_or("Only web and mail links can be opened")?;
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}
