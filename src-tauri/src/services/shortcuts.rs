use serde::{Deserialize, Serialize};
use std::path::Path;
use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

pub const DEFAULT_MAIN_SHORTCUT: &str = "Ctrl+Alt+N";
pub const DEFAULT_FLOATING_SHORTCUT: &str = "Ctrl+Alt+Q";
pub const DEFAULT_CAPTURE_SHORTCUT: &str = "Ctrl+Alt+S";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ShortcutEntry {
    pub accelerator: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GlobalShortcutsConfig {
    pub main_window: ShortcutEntry,
    pub floating_note: ShortcutEntry,
    // missing in files saved before 0.3: without a default the user's own keys would be lost
    #[serde(default = "default_capture")]
    pub capture_selection: ShortcutEntry,
}

fn default_capture() -> ShortcutEntry {
    ShortcutEntry { accelerator: DEFAULT_CAPTURE_SHORTCUT.to_string(), enabled: true }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShortcutAction {
    MainWindow,
    FloatingNote,
    CaptureSelection,
}

impl ShortcutAction {
    const ALL: [Self; 3] = [Self::MainWindow, Self::FloatingNote, Self::CaptureSelection];
}

pub type ActiveKeys = Vec<(ShortcutAction, Shortcut)>;

impl GlobalShortcutsConfig {
    fn entry_mut(&mut self, action: ShortcutAction) -> &mut ShortcutEntry {
        match action {
            ShortcutAction::MainWindow => &mut self.main_window,
            ShortcutAction::FloatingNote => &mut self.floating_note,
            ShortcutAction::CaptureSelection => &mut self.capture_selection,
        }
    }

    /// Registers every key that is on. Stops at the first one that cannot be used.
    pub fn register_all(
        &self,
        mut register: impl FnMut(Shortcut) -> Result<(), String>,
    ) -> Result<ActiveKeys, String> {
        let mut config = self.clone();
        let mut keys = ActiveKeys::new();
        for action in ShortcutAction::ALL {
            add_key(&mut keys, action, config.entry_mut(action), &mut register)?;
        }
        Ok(keys)
    }

    /// For startup: a key another app already holds is off for this run, the others still work.
    pub fn register_available(
        mut self,
        mut register: impl FnMut(Shortcut) -> Result<(), String>,
    ) -> (Self, ActiveKeys) {
        let mut keys = ActiveKeys::new();
        for action in ShortcutAction::ALL {
            let entry = self.entry_mut(action);
            if let Err(e) = add_key(&mut keys, action, entry, &mut register) {
                log::warn!("[Shortcuts] {e}");
                entry.enabled = false;
            }
        }
        (self, keys)
    }
}

fn add_key(
    keys: &mut ActiveKeys,
    action: ShortcutAction,
    entry: &ShortcutEntry,
    register: &mut impl FnMut(Shortcut) -> Result<(), String>,
) -> Result<(), String> {
    if !entry.enabled {
        return Ok(());
    }
    let key = parse_shortcut(&entry.accelerator)?;
    if keys.iter().any(|(_, used)| *used == key) {
        return Err(format!("{} is already used by another Neutrino shortcut", entry.accelerator));
    }
    register(key).map_err(|e| format!("Failed to register {}: {}", entry.accelerator, e))?;
    keys.push((action, key));
    Ok(())
}

impl Default for GlobalShortcutsConfig {
    fn default() -> Self {
        Self {
            main_window: ShortcutEntry {
                accelerator: DEFAULT_MAIN_SHORTCUT.to_string(),
                enabled: true,
            },
            floating_note: ShortcutEntry {
                accelerator: DEFAULT_FLOATING_SHORTCUT.to_string(),
                enabled: true,
            },
            capture_selection: default_capture(),
        }
    }
}

/// Returns true when the shortcut should restore/show the window instead of hiding it.
/// Minimized windows on Windows still report `is_visible() == true`, so checking
/// `is_minimized` prevents requiring two presses to restore.
pub fn should_restore_window(is_visible: bool, is_minimized: bool) -> bool {
    !is_visible || is_minimized
}

pub fn parse_shortcut(accel: &str) -> Result<Shortcut, String> {
    let trimmed = accel.trim();
    if trimmed.is_empty() {
        return Err("Shortcut cannot be empty".to_string());
    }

    let mut modifiers = Modifiers::empty();
    let mut key_code: Option<Code> = None;

    for raw_part in trimmed.split('+') {
        let part = raw_part.trim();
        if part.is_empty() {
            return Err(format!("Invalid shortcut format: '{}'", accel));
        }
        match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => modifiers |= Modifiers::CONTROL,
            "alt" | "option" => modifiers |= Modifiers::ALT,
            "shift" => modifiers |= Modifiers::SHIFT,
            "super" | "meta" | "cmd" | "win" => modifiers |= Modifiers::SUPER,
            other => {
                if key_code.is_some() {
                    return Err(format!("Multiple keys in shortcut: '{}'", accel));
                }
                key_code = Some(parse_code(other).ok_or_else(|| {
                    format!("Unsupported key '{}' in shortcut '{}'", part, accel)
                })?);
            }
        }
    }

    if modifiers.is_empty() {
        return Err("Global shortcut must include at least one modifier (Ctrl, Alt, Shift)".to_string());
    }

    let code = key_code.ok_or_else(|| format!("Shortcut '{}' is missing a key", accel))?;
    Ok(Shortcut::new(Some(modifiers), code))
}

fn parse_code(key: &str) -> Option<Code> {
    match key {
        "a" => Some(Code::KeyA),
        "b" => Some(Code::KeyB),
        "c" => Some(Code::KeyC),
        "d" => Some(Code::KeyD),
        "e" => Some(Code::KeyE),
        "f" => Some(Code::KeyF),
        "g" => Some(Code::KeyG),
        "h" => Some(Code::KeyH),
        "i" => Some(Code::KeyI),
        "j" => Some(Code::KeyJ),
        "k" => Some(Code::KeyK),
        "l" => Some(Code::KeyL),
        "m" => Some(Code::KeyM),
        "n" => Some(Code::KeyN),
        "o" => Some(Code::KeyO),
        "p" => Some(Code::KeyP),
        "q" => Some(Code::KeyQ),
        "r" => Some(Code::KeyR),
        "s" => Some(Code::KeyS),
        "t" => Some(Code::KeyT),
        "u" => Some(Code::KeyU),
        "v" => Some(Code::KeyV),
        "w" => Some(Code::KeyW),
        "x" => Some(Code::KeyX),
        "y" => Some(Code::KeyY),
        "z" => Some(Code::KeyZ),
        "0" => Some(Code::Digit0),
        "1" => Some(Code::Digit1),
        "2" => Some(Code::Digit2),
        "3" => Some(Code::Digit3),
        "4" => Some(Code::Digit4),
        "5" => Some(Code::Digit5),
        "6" => Some(Code::Digit6),
        "7" => Some(Code::Digit7),
        "8" => Some(Code::Digit8),
        "9" => Some(Code::Digit9),
        "f1" => Some(Code::F1),
        "f2" => Some(Code::F2),
        "f3" => Some(Code::F3),
        "f4" => Some(Code::F4),
        "f5" => Some(Code::F5),
        "f6" => Some(Code::F6),
        "f7" => Some(Code::F7),
        "f8" => Some(Code::F8),
        "f9" => Some(Code::F9),
        "f10" => Some(Code::F10),
        "f11" => Some(Code::F11),
        "f12" => Some(Code::F12),
        "space" => Some(Code::Space),
        "tab" => Some(Code::Tab),
        "enter" => Some(Code::Enter),
        "backspace" => Some(Code::Backspace),
        "delete" => Some(Code::Delete),
        "home" => Some(Code::Home),
        "end" => Some(Code::End),
        "pageup" => Some(Code::PageUp),
        "pagedown" => Some(Code::PageDown),
        "up" | "arrowup" => Some(Code::ArrowUp),
        "down" | "arrowdown" => Some(Code::ArrowDown),
        "left" | "arrowleft" => Some(Code::ArrowLeft),
        "right" | "arrowright" => Some(Code::ArrowRight),
        "-" | "minus" => Some(Code::Minus),
        "=" | "equal" => Some(Code::Equal),
        "[" | "bracketleft" => Some(Code::BracketLeft),
        "]" | "bracketright" => Some(Code::BracketRight),
        ";" | "semicolon" => Some(Code::Semicolon),
        "'" | "quote" => Some(Code::Quote),
        "," | "comma" => Some(Code::Comma),
        "." | "period" => Some(Code::Period),
        "/" | "slash" => Some(Code::Slash),
        "\\" | "backslash" => Some(Code::Backslash),
        "`" | "backquote" => Some(Code::Backquote),
        _ => None,
    }
}

pub fn load_config(data_dir: &Path) -> GlobalShortcutsConfig {
    let path = data_dir.join("shortcuts.json");
    match std::fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
        Err(_) => GlobalShortcutsConfig::default(),
    }
}

pub fn save_config(data_dir: &Path, config: &GlobalShortcutsConfig) -> Result<(), String> {
    let path = data_dir.join("shortcuts.json");
    let raw = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    std::fs::write(&path, raw).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_do_not_collide_with_vscode_or_system_shortcuts() {
        let cfg = GlobalShortcutsConfig::default();
        assert_eq!(cfg.main_window.accelerator, "Ctrl+Alt+N");
        assert_eq!(cfg.floating_note.accelerator, "Ctrl+Alt+Q");
        assert!(cfg.main_window.enabled);
        assert!(cfg.floating_note.enabled);
        assert!(parse_shortcut(&cfg.main_window.accelerator).is_ok());
        assert!(parse_shortcut(&cfg.floating_note.accelerator).is_ok());
    }

    #[test]
    fn parse_shortcut_validates_modifiers_and_keys() {
        let s = parse_shortcut("Ctrl+Alt+Q").unwrap();
        assert!(s.matches(Modifiers::CONTROL | Modifiers::ALT, Code::KeyQ));

        assert!(parse_shortcut("Q").is_err());
        assert!(parse_shortcut("Ctrl+Alt").is_err());
        assert!(parse_shortcut("").is_err());
        assert!(parse_shortcut("Ctrl+UnknownKey").is_err());
    }

    #[test]
    fn minimized_visible_window_restores_on_first_press() {
        assert!(should_restore_window(true, true));
        assert!(should_restore_window(false, false));
        assert!(should_restore_window(false, true));
        assert!(!should_restore_window(true, false));
    }

    #[test]
    fn config_persists_and_reloads() {
        let dir = std::env::temp_dir().join(format!("neutrino-shortcuts-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let cfg = GlobalShortcutsConfig {
            main_window: ShortcutEntry {
                accelerator: "Ctrl+Alt+M".to_string(),
                enabled: true,
            },
            floating_note: ShortcutEntry {
                accelerator: "Ctrl+Alt+Q".to_string(),
                enabled: false,
            },
            capture_selection: ShortcutEntry {
                accelerator: "Ctrl+Alt+C".to_string(),
                enabled: false,
            },
        };
        save_config(&dir, &cfg).unwrap();
        assert_eq!(load_config(&dir), cfg);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn entry(accelerator: &str, enabled: bool) -> ShortcutEntry {
        ShortcutEntry { accelerator: accelerator.to_string(), enabled }
    }

    #[test]
    fn a_file_from_an_older_version_keeps_the_users_keys() {
        let dir = std::env::temp_dir().join(format!("neutrino-shortcuts-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("shortcuts.json"),
            r#"{"main_window":{"accelerator":"Ctrl+Alt+M","enabled":true},
                "floating_note":{"accelerator":"Ctrl+Shift+J","enabled":false}}"#,
        )
        .unwrap();
        let cfg = load_config(&dir);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(cfg.main_window, entry("Ctrl+Alt+M", true));
        assert_eq!(cfg.floating_note, entry("Ctrl+Shift+J", false));
        assert_eq!(cfg.capture_selection, entry("Ctrl+Alt+S", true));
    }

    #[test]
    fn a_key_held_by_another_app_leaves_the_others_working() {
        let taken = parse_shortcut("Ctrl+Alt+S").unwrap();
        let hold = |key: Shortcut| if key == taken { Err("in use".to_string()) } else { Ok(()) };

        let (cfg, keys) = GlobalShortcutsConfig::default().register_available(hold);
        let actions: Vec<_> = keys.iter().map(|(action, _)| *action).collect();
        assert_eq!(actions, [ShortcutAction::MainWindow, ShortcutAction::FloatingNote]);
        assert!(!cfg.capture_selection.enabled, "Settings must not show it as on");

        // turning it on in Settings says why it cannot be used
        let error = GlobalShortcutsConfig::default().register_all(hold).unwrap_err();
        assert!(error.contains("Ctrl+Alt+S") && error.contains("in use"), "{error}");
        // and changing another key is still possible
        assert_eq!(cfg.register_all(hold).unwrap().len(), 2);
    }

    #[test]
    fn a_key_the_user_already_chose_wins_over_the_new_default() {
        let cfg = GlobalShortcutsConfig {
            floating_note: entry("Ctrl+Alt+S", true),
            ..Default::default()
        };
        assert!(cfg.register_all(|_| Ok(())).is_err());
        let (cfg, keys) = cfg.register_available(|_| Ok(()));
        assert!(cfg.floating_note.enabled && !cfg.capture_selection.enabled);
        assert_eq!(keys.len(), 2);
    }
}
