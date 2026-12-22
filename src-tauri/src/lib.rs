// Prevents additional console window on Windows in release, DO NOT REMOVE!!
use tauri::{Manager, Emitter, menu::{Menu, MenuItem}, tray::{TrayIconBuilder, TrayIconEvent}};

mod core;
mod database;
mod debug;
mod commands;
mod documents;
mod http_server;
mod services;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Neutrino!", name)
}

// Optional: Get available system memory for cache auto-adjustment
// Currently not used, but kept for future debugging/optimization
#[tauri::command]
fn get_available_memory() -> u64 {
    use sysinfo::System;
    let mut sys = System::new_all();
    sys.refresh_memory();
    sys.available_memory() // Returns bytes
}

#[tauri::command]
async fn show_main_window(app: tauri::AppHandle) -> Result<(), String> {
    log::info!("[Vite] Build complete");
    log::info!("[App] Showing window...");

    let window = app.get_webview_window("main").ok_or("Window not found")?;
    window.show().map_err(|e| e.to_string())?;

    #[cfg(debug_assertions)]
    {
        window.open_devtools();
        log::info!("[Setup] DevTools opened");
    }

    Ok(())
}

#[tauri::command]
async fn toggle_window_visibility(app: tauri::AppHandle) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("Window not found")?;
    if window.is_visible().map_err(|e| e.to_string())? {
        window.hide().map_err(|e| e.to_string())?;
    } else {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn toggle_floating_note(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::WebviewUrl;
    use tauri::WebviewWindowBuilder;

    // Check if floating note window already exists
    if let Some(window) = app.get_webview_window("floating-note") {
        // If exists, toggle visibility
        if window.is_visible().map_err(|e| e.to_string())? {
            window.hide().map_err(|e| e.to_string())?;
        } else {
            // Detect context BEFORE showing window
            if let Ok(context) = services::context_detection::get_active_window_context() {
                log::debug!("[FloatingNote] Detected context: {} - {}", context.app_name, context.window_title);
                // Emit context to frontend
                let _ = app.emit("floating-note-context", context);
            }

            let _ = window.unminimize();
            window.show().map_err(|e| e.to_string())?;
            window.set_focus().map_err(|e| e.to_string())?;
        }
    } else {
        // Detect context BEFORE creating window
        if let Ok(context) = services::context_detection::get_active_window_context() {
            log::debug!("[FloatingNote] Detected context: {} - {}", context.app_name, context.window_title);
            // Emit context to frontend
            let _ = app.emit("floating-note-context", context);
        }

        // Create new floating note window
        let window = WebviewWindowBuilder::new(
            &app,
            "floating-note",
            WebviewUrl::App("floating-note".into())
        )
        .title("Quick Capture")
        .inner_size(410.0, 583.0)
        .min_inner_size(320.0, 450.0)
        .resizable(true)
        .decorations(false)
        .visible(false)
        .center()
        .always_on_top(true)
        .build()
        .map_err(|e| e.to_string())?;

        // Show window after creation
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ========== Context Detection & Clipboard ==========

#[tauri::command]
fn get_window_context() -> Result<services::context_detection::WindowContext, String> {
    services::context_detection::get_active_window_context()
}

use once_cell::sync::Lazy;
use std::sync::Mutex;

static CONTEXT_MONITOR: Lazy<Mutex<services::context_monitor::ContextMonitor>> =
    Lazy::new(|| Mutex::new(services::context_monitor::ContextMonitor::new()));

fn get_context_monitor() -> &'static Mutex<services::context_monitor::ContextMonitor> {
    &CONTEXT_MONITOR
}

static CLIPBOARD_MONITOR: Lazy<Mutex<services::clipboard_monitor::ClipboardMonitor>> =
    Lazy::new(|| Mutex::new(services::clipboard_monitor::ClipboardMonitor::new()));

struct ActiveShortcuts {
    config: services::shortcuts::GlobalShortcutsConfig,
    main_shortcut: Option<tauri_plugin_global_shortcut::Shortcut>,
    floating_shortcut: Option<tauri_plugin_global_shortcut::Shortcut>,
}

static ACTIVE_SHORTCUTS: Lazy<Mutex<ActiveShortcuts>> = Lazy::new(|| {
    let config = services::shortcuts::GlobalShortcutsConfig::default();
    let main_shortcut = services::shortcuts::parse_shortcut(&config.main_window.accelerator).ok();
    let floating_shortcut = services::shortcuts::parse_shortcut(&config.floating_note.accelerator).ok();
    Mutex::new(ActiveShortcuts {
        config,
        main_shortcut,
        floating_shortcut,
    })
});

fn apply_global_shortcuts(
    app: &tauri::AppHandle,
    config: services::shortcuts::GlobalShortcutsConfig,
    persist: bool,
) -> Result<services::shortcuts::GlobalShortcutsConfig, String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;

    let next_main = if config.main_window.enabled {
        Some(services::shortcuts::parse_shortcut(&config.main_window.accelerator)?)
    } else {
        None
    };
    let next_floating = if config.floating_note.enabled {
        Some(services::shortcuts::parse_shortcut(&config.floating_note.accelerator)?)
    } else {
        None
    };

    if let (Some(m), Some(f)) = (next_main, next_floating)
        && m == f {
            return Err("Both global shortcuts cannot use the same key combination".to_string());
        }

    let mut guard = ACTIVE_SHORTCUTS.lock().unwrap();
    let prev_main = guard.main_shortcut;
    let prev_floating = guard.floating_shortcut;

    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let register_result: Result<(), String> = (|| {
        if let Some(s) = next_main {
            gs.register(s)
                .map_err(|e| format!("Failed to register {}: {}", config.main_window.accelerator, e))?;
        }
        if let Some(s) = next_floating {
            gs.register(s)
                .map_err(|e| format!("Failed to register {}: {}", config.floating_note.accelerator, e))?;
        }
        Ok(())
    })();

    if let Err(err) = register_result {
        let _ = gs.unregister_all();
        if let Some(s) = prev_main {
            let _ = gs.register(s);
        }
        if let Some(s) = prev_floating {
            let _ = gs.register(s);
        }
        return Err(err);
    }

    if persist
        && let Ok(dir) = documents::storage::data_dir(app) {
            let _ = services::shortcuts::save_config(&dir, &config);
        }

    guard.config = config.clone();
    guard.main_shortcut = next_main;
    guard.floating_shortcut = next_floating;
    Ok(config)
}

#[tauri::command]
fn get_global_shortcuts() -> services::shortcuts::GlobalShortcutsConfig {
    ACTIVE_SHORTCUTS.lock().unwrap().config.clone()
}

#[tauri::command]
fn update_global_shortcuts(
    app: tauri::AppHandle,
    config: services::shortcuts::GlobalShortcutsConfig,
) -> Result<services::shortcuts::GlobalShortcutsConfig, String> {
    apply_global_shortcuts(&app, config, true)
}

fn get_clipboard_monitor() -> &'static Mutex<services::clipboard_monitor::ClipboardMonitor> {
    &CLIPBOARD_MONITOR
}

#[tauri::command]
fn start_context_monitor(app: tauri::AppHandle, interval_ms: Option<u64>) -> Result<(), String> {
    let monitor = get_context_monitor().lock().unwrap();
    monitor.start(app, interval_ms.unwrap_or(1000)); // Check every 1 second
    Ok(())
}

#[tauri::command]
fn stop_context_monitor() -> Result<(), String> {
    let monitor = get_context_monitor().lock().unwrap();
    monitor.stop();
    Ok(())
}

#[tauri::command]
fn is_context_monitor_enabled() -> bool {
    let monitor = get_context_monitor().lock().unwrap();
    monitor.is_enabled()
}

#[tauri::command]
fn get_capture_settings(app: tauri::AppHandle) -> Result<services::clipboard_monitor::CaptureConfig, String> {
    let data_dir = documents::storage::data_dir(&app).map_err(|e| e.to_string())?;
    Ok(services::clipboard_monitor::load_config(&data_dir))
}

#[tauri::command]
fn update_capture_settings(
    app: tauri::AppHandle,
    config: services::clipboard_monitor::CaptureConfig,
) -> Result<(), String> {
    let data_dir = documents::storage::data_dir(&app).map_err(|e| e.to_string())?;
    // one lock for file and listener, so quick toggles cannot leave them disagreeing
    let monitor = get_clipboard_monitor().lock().unwrap();
    // turning off stops first: a failed save must not keep the clipboard watched
    if !config.clipboard_enabled {
        monitor.stop();
    }
    services::clipboard_monitor::save_config(&data_dir, &config).map_err(|e| {
        if config.clipboard_enabled {
            e
        } else {
            format!("Stopped for now, but it will start again at next launch. {e}")
        }
    })?;
    if config.clipboard_enabled {
        monitor.start(app);
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // scratch-data runs (e2e) must be able to start next to a running app
    let builder = if std::env::var("NEUTRINO_DATA_DIR").is_ok() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // When second instance is launched, show the main window from tray
            log::info!("[Single Instance] Another instance detected, restoring window from tray");
            if let Some(window) = app.get_webview_window("main") {
                // Restore window visibility
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
                
                // Flash taskbar to get user attention (Windows)
                let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
                
                log::info!("[Single Instance] Window restored successfully");
            } else {
                log::error!("[Single Instance] Could not find main window!");
            }
        }))
    };
    builder
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    use tauri_plugin_global_shortcut::ShortcutState;

                    // Only respond to key press, not release
                    if event.state == ShortcutState::Pressed {
                        // Guard against Windows OS key-repeat firing show/hide twice in one press.
                        use std::sync::atomic::{AtomicU64, Ordering};
                        use std::time::{SystemTime, UNIX_EPOCH};
                        static LAST_PRESS_MS: AtomicU64 = AtomicU64::new(0);
                        let now_ms = SystemTime::now()
                            .duration_since(UNIX_EPOCH)
                            .map(|d| d.as_millis() as u64)
                            .unwrap_or(0);
                        let prev_ms = LAST_PRESS_MS.load(Ordering::Relaxed);
                        if now_ms.saturating_sub(prev_ms) < 300 {
                            return;
                        }
                        LAST_PRESS_MS.store(now_ms, Ordering::Relaxed);

                        // Check which configured shortcut was pressed
                        let (is_main_window_shortcut, is_floating_note_shortcut) = {
                            let guard = ACTIVE_SHORTCUTS.lock().unwrap();
                            (
                                guard.main_shortcut.map(|s| s == *shortcut).unwrap_or(false),
                                guard.floating_shortcut.map(|s| s == *shortcut).unwrap_or(false),
                            )
                        };

                        if is_main_window_shortcut {
                            // Toggle main window; restore on first press if hidden or minimized
                            if let Some(window) = app.get_webview_window("main") {
                                let is_visible = window.is_visible().unwrap_or(false);
                                let is_minimized = window.is_minimized().unwrap_or(false);
                                if services::shortcuts::should_restore_window(is_visible, is_minimized) {
                                    let _ = window.unminimize();
                                    let _ = window.show();
                                    let _ = window.set_focus();
                                } else {
                                    let _ = window.hide();
                                }
                            }
                        } else if is_floating_note_shortcut {
                            // Toggle floating note window
                            let app_handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                if let Err(e) = toggle_floating_note(app_handle).await {
                                    log::error!("[FloatingNote] Error: {}", e);
                                }
                            });
                        }
                    }
                })
                .build()
        )
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(if cfg!(debug_assertions) { log::LevelFilter::Debug } else { log::LevelFilter::Info })
                .level_for("sqlx", log::LevelFilter::Warn)
                .build(),
        )
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            greet,
            get_available_memory, // For future cache optimization
            show_main_window,
            commands::export_note_markdown,
            toggle_window_visibility,
            toggle_floating_note,
            get_global_shortcuts,
            update_global_shortcuts,
            commands::get_backup_settings,
            commands::update_backup_settings,
            commands::back_up_now,
            commands::open_backup_folder,

            // ========== Context Detection & Clipboard ==========
            get_window_context,
            start_context_monitor,
            stop_context_monitor,
            is_context_monitor_enabled,
            get_capture_settings,
            update_capture_settings,

            // ========== Session Management ==========
            commands::create_research_session,
            commands::get_research_sessions,
            commands::delete_research_session,
            commands::update_research_session,
            commands::update_session_phase,
            commands::save_context_snapshot,
            commands::get_context_snapshot,

            // ========== Document Management ==========
            commands::create_document,
            commands::import_document,
            commands::delete_all_documents,
            commands::restore_document,
            commands::delete_document,
            commands::get_all_documents,
            commands::get_document_by_id,
            commands::get_documents_by_session,
            commands::update_document_reading_progress,
            commands::search_documents,
            commands::search_documents_with_context,

            // ========== Session-Document Relationships ==========
            commands::add_document_to_session,
            commands::remove_document_from_session,
            commands::update_session_document_notes,

            // ========== PDF Management ==========
            commands::pdf_get_app_directories,
            commands::pdf_save_file,
            commands::pdf_import_from_path,
            commands::pdf_extract_metadata,

            // ========== Reading Events (Highlights) ==========
            commands::create_highlight,
            commands::get_highlights_by_page,
            commands::get_highlights_by_document,
            commands::update_highlight_note,
            commands::delete_highlight,
            commands::restore_highlight,
            commands::get_recent_highlights_by_session,
            commands::link_highlight_to_note,
            commands::unlink_highlight_from_note,
            commands::get_highlights_by_linked_note,
            commands::get_highlight,
            commands::get_highlight_anchor,
            commands::resolve_document_anchors,

            // ========== Note Management ==========
            commands::create_note,
            commands::get_note,
            commands::get_notes,
            commands::update_note,
            commands::delete_note,
            commands::restore_note,
            commands::list_trash,
            commands::delete_trashed_item,
            commands::empty_trash,
            commands::get_trash_settings,
            commands::update_trash_settings,
            commands::search_notes,
            commands::search_note_titles,

            // ========== Folder Management ==========
            commands::get_document_hash,
            commands::get_document_identifiers,
            commands::find_document_by_identifier,
            commands::get_http_server_port,
            commands::save_document_pages,
            commands::get_document_page,
            commands::search_document_pages,
            commands::create_folder,
            commands::get_folders,
            commands::get_folder,
            commands::update_folder,
            commands::delete_folder,

            // ========== Note Links (Bidirectional Linking) ==========
            commands::create_note_link,
            commands::resolve_note_link,
            commands::get_backlinks,
            commands::get_document_backlinks,
            commands::search_link_targets,
            commands::sync_note_links,
            commands::delete_note_link,

            // ========== Concepts & Cross-Reference ==========
            commands::create_concept,
            commands::link_concept_to_document,
            commands::link_concept_to_note,
            commands::get_cross_references,
            commands::get_all_concepts,

            // ========== Transactions ==========
            commands::create_session_with_documents,

            // ========== Debug/Admin ==========
            commands::clear_all_data,
            commands::get_database_stats,
            commands::check_database_integrity,
            commands::vacuum_database,
            commands::get_fts_debug_info,
            commands::rebuild_fts_index,

            // ========== AI Integration ==========
            commands::call_gemini_api,
            commands::set_gemini_api_key,
            commands::has_gemini_api_key,
            commands::delete_gemini_api_key,
            commands::test_gemini_connection,
        ])
        .setup(|app| {
            let setup_start = std::time::Instant::now();
            log::info!("[Setup] Starting...");

            // Load .env file for environment variables (like GEMINI_API_KEY)
            // Try src-tauri/.env first (production/secure), then fallback to root .env (dev)
            let env_path = std::path::Path::new("src-tauri/.env");
            if env_path.exists() {
                match dotenvy::from_path(env_path) {
                    Ok(_) => log::info!("[Setup] .env file loaded from src-tauri/.env"),
                    Err(e) => log::warn!("[Setup] Warning: Could not load src-tauri/.env: {}", e),
                }
            } else if let Err(e) = dotenvy::dotenv() {
                log::warn!("[Setup] Warning: Could not load .env file: {}", e);
            } else {
                log::info!("[Setup] .env file loaded from root");
            }

            log::info!("[Vite] Building UI...");

            // Initialize database SYNCHRONOUSLY before anything else
            let app_data_dir = documents::storage::data_dir(app.handle())
                .expect("Failed to resolve app data directory");

            std::fs::create_dir_all(&app_data_dir)
                .expect("Failed to create app data directory");

            let database_path = app_data_dir.join("neutrino.db");
            let database_url = format!("sqlite://{}", database_path.display());

            // Block and wait for database to be ready
            let db_start = std::time::Instant::now();
            let db = tauri::async_runtime::block_on(async {
                database::Database::new(&database_url).await
                    .expect("Failed to initialize database")
            });
            let backfill_db = db.clone();
            let purge_db = db.clone();
            let purge_app = app.handle().clone();
            app.manage(db);
            tauri::async_runtime::spawn(async move {
                documents::import::backfill_hashes(&backfill_db).await;
                documents::import::repair_garbled_pdf_titles(&backfill_db).await;
            });
            tauri::async_runtime::spawn(async move {
                if let Err(e) = commands::purge(&purge_db, &purge_app).await {
                    log::warn!("[Trash] Auto-empty failed: {e}");
                }
            });
            log::info!("[Setup] Database initialized in {}ms", db_start.elapsed().as_millis());

            // Start HTTP server for PDF streaming
            http_server::start_http_server(app.handle().clone());
            log::info!("[Setup] HTTP server started");

            // Setup system tray
            let show_item = MenuItem::with_id(app, "show", "Show", true, None::<&str>).unwrap();
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>).unwrap();
            let menu = Menu::with_items(app, &[&show_item, &quit_item]).unwrap();

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .on_menu_event(|app, event| {
                    match event.id.as_ref() {
                        "show" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.unminimize();
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                        "quit" => {
                            let _ = app.emit("app-before-quit", ());
                            let handle = app.clone();
                            tauri::async_runtime::spawn(async move {
                                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                                handle.exit(0);
                            });
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(|_tray, event| {
                    if let TrayIconEvent::Click { button, .. } = event
                        && button == tauri::tray::MouseButton::Left {
                            // Double-click to show window (handled by TrayIconEvent::DoubleClick in v2)
                        }
                })
                .build(app)?;
            log::info!("[Setup] System tray initialized");

            // Register configured global shortcuts (default: Ctrl+Alt+N and Ctrl+Alt+Q)
            let shortcut_cfg = services::shortcuts::load_config(&app_data_dir);
            match apply_global_shortcuts(app.handle(), shortcut_cfg, false) {
                Ok(applied) => log::info!(
                    "[Setup] Global shortcuts active: main={} ({}), floating={} ({})",
                    applied.main_window.accelerator,
                    applied.main_window.enabled,
                    applied.floating_note.accelerator,
                    applied.floating_note.enabled
                ),
                Err(e) => log::error!("[Setup] Failed to register global shortcuts: {}", e),
            }

            // Context monitor is available but NOT started automatically
            // Start it manually from Debug Overlay for testing
            log::info!("[Setup] Context monitor available (start from Debug Overlay)");

            if services::clipboard_monitor::load_config(&app_data_dir).clipboard_enabled {
                get_clipboard_monitor().lock().unwrap().start(app.handle().clone());
            }

            log::info!("[Setup] Complete in {}ms", setup_start.elapsed().as_millis());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Prevent app from exiting when window is closed
            // Instead, hide the window so app continues running in tray
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                // Don't close the window, just hide it
                // This keeps the app running in the background
                window.hide().unwrap();
                api.prevent_close();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
