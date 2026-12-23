use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::core::capture::{clean_text, note_content, note_title, Source};
use crate::database::Database;
use crate::services::selection::{self, Unread};

static CURRENT_SESSION: Mutex<Option<Uuid>> = Mutex::new(None);
static CAPTURING: AtomicBool = AtomicBool::new(false);

/// The session open in the main window: captured text goes there.
#[tauri::command]
pub fn set_current_session(window: tauri::WebviewWindow, session_id: Option<String>) -> Result<(), String> {
    // the floating note loads the same session code but has no session of its own
    if window.label() != "main" {
        return Ok(());
    }
    let session = session_id.map(|id| Uuid::parse_str(&id)).transpose().map_err(|e| e.to_string())?;
    *CURRENT_SESSION.lock().unwrap() = session;
    Ok(())
}

/// Saves the text selected in the app in front. Returns at once: the other app may answer slowly.
pub fn capture_selection(app: &AppHandle) {
    if CAPTURING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let _done = Done;
        match save_selection(&app) {
            Ok(()) => log::info!("[Capture] Saved the selected text"),
            Err(e) => log::warn!("[Capture] Not saved: {e}"),
        }
    });
}

struct Done;

impl Drop for Done {
    fn drop(&mut self) {
        CAPTURING.store(false, Ordering::SeqCst);
    }
}

fn save_selection(app: &AppHandle) -> Result<(), String> {
    let selection = selection::read().map_err(|e| e.to_string())?;
    let text = clean_text(&selection.text).ok_or_else(|| Unread::Nothing.to_string())?;
    let source = Source::new(&selection.window.app_name, &selection.window.window_title);
    let session = *CURRENT_SESSION.lock().unwrap();

    let database = app.state::<Database>();
    let notes = database.notes();
    let saved = tauri::async_runtime::block_on(notes.save_capture(
        session,
        &note_title(&text),
        &note_content(&text, &source),
    ))
    .map_err(|e| e.to_string())?;

    // same event as the floating note: the main window reloads its lists
    let payload = serde_json::json!({ "noteId": saved.note_id, "sessionId": saved.session_id });
    app.emit("floating-note-saved", payload).map_err(|e| e.to_string())
}
