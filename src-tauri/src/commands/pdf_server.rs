#[tauri::command]
pub fn get_pdf_server_address() -> Result<&'static str, String> {
    crate::http_server::address().ok_or_else(|| "PDF server is not running".to_string())
}
