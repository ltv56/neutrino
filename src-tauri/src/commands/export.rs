use crate::core::file_name::markdown_file_name;
use tauri_plugin_dialog::DialogExt;

/// The path is picked here so the webview never names a file to write.
#[tauri::command]
pub async fn export_note_markdown(
    window: tauri::Window,
    title: String,
    content: String,
) -> Result<Option<String>, String> {
    let picked = window
        .dialog()
        .file()
        .set_parent(&window)
        .set_file_name(markdown_file_name(&title))
        .add_filter("Markdown", &["md"])
        .blocking_save_file();
    let Some(picked) = picked else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    tokio::fs::write(&path, content)
        .await
        .map_err(|e| format!("Could not write {}: {e}", path.display()))?;
    Ok(Some(path.display().to_string()))
}
