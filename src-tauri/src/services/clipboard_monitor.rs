use arboard::Clipboard;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use super::context_detection::{self, WindowContext};
use crate::core::content_type::{detect_content_type, ContentType};
use crate::core::listener_state::ListenerState;

#[cfg(target_os = "windows")]
use clipboard_master::{Master, ClipboardHandler, CallbackResult, Shutdown};

#[cfg(not(target_os = "windows"))]
type Shutdown = ();

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipboardContent {
    pub content: String,
    pub content_type: ContentType,
    pub timestamp: i64,
    pub context: Option<WindowContext>,
}

/// All off by default. A file from an older version lacks the newer fields.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct CaptureConfig {
    /// Nothing reads the clipboard before the user turns this on.
    pub clipboard_enabled: bool,
    /// The capture shortcut collects the passages of one page or document in one note.
    pub one_note_per_source: bool,
}

pub fn load_config(data_dir: &Path) -> CaptureConfig {
    std::fs::read_to_string(data_dir.join("capture.json"))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

pub fn save_config(data_dir: &Path, config: &CaptureConfig) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    let partial = data_dir.join("capture.json.tmp");
    std::fs::write(&partial, raw)
        .and_then(|()| std::fs::rename(&partial, data_dir.join("capture.json")))
        .map_err(|e| format!("Could not save capture settings: {e}"))
}

pub struct ClipboardMonitor {
    last_content: Arc<Mutex<Option<String>>>,
    listener: Arc<Mutex<ListenerState<Shutdown>>>,
}

impl ClipboardMonitor {
    pub fn new() -> Self {
        Self {
            last_content: Arc::new(Mutex::new(None)),
            listener: Arc::new(Mutex::new(ListenerState::new())),
        }
    }

    #[cfg(target_os = "windows")]
    pub fn start(&self, app: AppHandle) {
        let epoch = match self.listener.lock().unwrap().begin() {
            Some(e) => e,
            None => {
                log::debug!("[ClipboardMonitor] Already running, start ignored");
                return;
            }
        };

        let last_content = Arc::clone(&self.last_content);
        let listener = Arc::clone(&self.listener);

        // Initialize with current clipboard to prevent emitting old content
        if let Ok(mut clipboard) = Clipboard::new()
            && let Ok(text) = clipboard.get_text() {
                *last_content.lock().unwrap() = Some(text);
            }

        std::thread::spawn(move || {
            let handler = ClipboardChangeHandler { app, last_content };

            match Master::new(handler) {
                Ok(mut master) => {
                    // a stopped or replaced listener gets its handle back and shuts down at once
                    let stale = listener.lock().unwrap().attach(epoch, master.shutdown_channel());
                    drop(stale);
                    log::info!("[ClipboardMonitor] Clipboard listener started (real-time)");
                    let _ = master.run();
                    log::info!("[ClipboardMonitor] Clipboard listener stopped");
                }
                Err(e) => {
                    log::error!("[ClipboardMonitor] Failed to start clipboard listener: {}", e);
                }
            }
            listener.lock().unwrap().finished(epoch);
        });
    }

    #[cfg(not(target_os = "windows"))]
    pub fn start(&self, _app: AppHandle) {
        log::error!("[ClipboardMonitor] Not supported on this platform");
    }

    pub fn stop(&self) {
        // dropping the handle wakes the listener thread and ends its loop
        let handle = self.listener.lock().unwrap().stop();
        drop(handle);
    }
}

#[cfg(target_os = "windows")]
struct ClipboardChangeHandler {
    app: AppHandle,
    last_content: Arc<Mutex<Option<String>>>,
}

/// The clipboard changes Neutrino makes itself while it copies a selection.
#[cfg(target_os = "windows")]
pub(super) mod own_changes {
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;

    static ACTIVE: AtomicBool = AtomicBool::new(false);
    static LAST: AtomicU32 = AtomicU32::new(0);

    pub struct Guard;

    impl Guard {
        pub fn new() -> Self {
            ACTIVE.store(true, Ordering::SeqCst);
            Self
        }
    }

    impl Drop for Guard {
        fn drop(&mut self) {
            // the listener hears about the last change only after this
            LAST.store(unsafe { GetClipboardSequenceNumber() }, Ordering::SeqCst);
            ACTIVE.store(false, Ordering::SeqCst);
        }
    }

    pub fn made_the_latest() -> bool {
        ACTIVE.load(Ordering::SeqCst)
            || LAST.load(Ordering::SeqCst) == unsafe { GetClipboardSequenceNumber() }
    }
}

#[cfg(target_os = "windows")]
pub(super) fn is_sensitive_clipboard() -> bool {
    use windows::core::PCWSTR;
    use windows::Win32::System::DataExchange::{IsClipboardFormatAvailable, RegisterClipboardFormatW};

    // Standard Windows clipboard exclusion formats set by password managers
    // (1Password, Bitwarden, KeePass, Chrome/Edge) and Windows Clipboard History.
    const EXCLUDE_FORMATS: &[&str] = &[
        "ExcludeClipboardContentFromMonitorProcessing",
        "Clipboard Viewer Ignore",
        "CanIncludeInClipboardHistory",
    ];

    for name in EXCLUDE_FORMATS {
        let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
        let fmt = unsafe { RegisterClipboardFormatW(PCWSTR(wide.as_ptr())) };
        if fmt != 0 && unsafe { IsClipboardFormatAvailable(fmt) }.is_ok() {
            return true;
        }
    }
    false
}

#[cfg(target_os = "windows")]
impl ClipboardHandler for ClipboardChangeHandler {
    fn on_clipboard_change(&mut self) -> CallbackResult {
        if own_changes::made_the_latest() {
            return CallbackResult::Next;
        }

        // Read clipboard in separate thread to prevent blocking
        let app = self.app.clone();
        let last_content = Arc::clone(&self.last_content);

        std::thread::spawn(move || {
            if is_sensitive_clipboard() {
                log::debug!("[ClipboardMonitor] Skipping sensitive/excluded clipboard content");
                return;
            }

            // Create new Clipboard instance for each read
            let clipboard_result = Clipboard::new();
            if clipboard_result.is_err() {
                return;
            }

            let mut clipboard = clipboard_result.unwrap();

            match clipboard.get_text() {
                Ok(text) => {
                    let mut last = last_content.lock().unwrap();

                    if last.as_ref() != Some(&text) {
                        *last = Some(text.clone());

                        let content_type = detect_content_type(&text);
                        let context = context_detection::get_active_window_context().ok();

                        if let Some(ref ctx) = context {
                            log::debug!("[Clipboard] Detected copy from: {} - {}", ctx.app_name, ctx.window_title);
                        }

                        let clipboard_content = ClipboardContent {
                            content: text,
                            content_type,
                            timestamp: chrono::Utc::now().timestamp_millis(),
                            context,
                        };

                        let _ = app.emit("clipboard-changed", clipboard_content);
                    }
                }
                Err(_) => {
                    let mut last = last_content.lock().unwrap();
                    *last = None;
                }
            }
        });

        CallbackResult::Next
    }

    fn on_clipboard_error(&mut self, error: std::io::Error) -> CallbackResult {
        log::error!("[ClipboardMonitor] Error: {}", error);
        CallbackResult::Next
    }
}

#[cfg(test)]
mod config_tests {
    use super::{load_config, save_config, CaptureConfig};

    #[test]
    fn clipboard_capture_is_off_until_the_user_turns_it_on() {
        let dir = std::env::temp_dir().join(format!("neutrino-capture-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();

        assert!(!load_config(&dir).clipboard_enabled);
        std::fs::write(dir.join("capture.json"), "not json").unwrap();
        assert!(!load_config(&dir).clipboard_enabled);

        for enabled in [true, false] {
            let config = CaptureConfig { clipboard_enabled: enabled, one_note_per_source: !enabled };
            save_config(&dir, &config).unwrap();
            assert_eq!(load_config(&dir), config);
        }
        // written before there was a second setting: the first one must survive
        std::fs::write(dir.join("capture.json"), r#"{ "clipboard_enabled": true }"#).unwrap();
        assert_eq!(load_config(&dir), CaptureConfig { clipboard_enabled: true, one_note_per_source: false });
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use clipboard_master::{CallbackResult, ClipboardHandler, Master};
    use std::sync::mpsc;
    use std::time::Duration;

    struct Noop;
    impl ClipboardHandler for Noop {
        fn on_clipboard_change(&mut self) -> CallbackResult {
            CallbackResult::Next
        }
    }

    #[test]
    fn dropping_shutdown_handle_ends_listener_without_a_clipboard_change() {
        let (tx, rx) = mpsc::channel();
        let (done_tx, done_rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut master = Master::new(Noop).unwrap();
            tx.send(master.shutdown_channel()).unwrap();
            let _ = master.run();
            done_tx.send(()).unwrap();
        });
        let handle = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        drop(handle);
        assert!(done_rx.recv_timeout(Duration::from_secs(5)).is_ok());
    }
}
