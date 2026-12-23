//! UI Automation first, because it leaves the clipboard alone. Apps that do not answer it
//! (PDFs in a browser, the first read in Chromium) get their copy shortcut instead.

use std::mem::size_of;
use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::core::Interface;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_INFORMATION};
use windows::Win32::UI::Accessibility::{
    CUIAutomation8, IUIAutomation, IUIAutomation2, IUIAutomationElement, IUIAutomationTextPattern,
    UIA_TextPatternId,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_C, VK_CONTROL, VK_INSERT, VK_LWIN, VK_MENU,
    VK_RWIN, VK_SHIFT,
};
use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId};

use super::clipboard::Snapshot;
use super::{Selection, Unread};
use crate::services::clipboard_monitor::{is_sensitive_clipboard, own_changes};
use crate::services::context_detection::get_active_window_context;

const ANSWER_TIMEOUT_MS: u32 = 1000;
const COPY_TIMEOUT: Duration = Duration::from_millis(500);
const RELEASE_TIMEOUT: Duration = Duration::from_millis(1000);

pub fn read() -> Result<Selection, Unread> {
    let pid = foreground_pid();
    if pid == std::process::id() {
        return Err(Unread::InNeutrino);
    }
    let window = get_active_window_context().map_err(|_| Unread::Nothing)?;

    let focused = ask_focused_element();
    if focused.is_password {
        return Err(Unread::Private);
    }
    let text = match focused.selection {
        Some(text) => Ok(text),
        None => copy_selection(focused.class.as_deref()),
    };
    match text {
        Ok(text) => Ok(Selection { text, window }),
        // Windows drops our keys silently there, which looks like an empty selection
        Err(Unread::Nothing) if is_above_us(pid) => Err(Unread::Administrator),
        Err(e) => Err(e),
    }
}

fn foreground_pid() -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid)) };
    pid
}

fn is_above_us(pid: u32) -> bool {
    match unsafe { OpenProcess(PROCESS_QUERY_INFORMATION, false, pid) } {
        Ok(process) => {
            let _ = unsafe { CloseHandle(process) };
            false
        }
        Err(_) => true,
    }
}

#[derive(Default)]
struct Focused {
    class: Option<String>,
    is_password: bool,
    selection: Option<String>,
}

fn ask_focused_element() -> Focused {
    unsafe {
        let initialized = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
        let focused = focused_element().map(|element| Focused {
            class: element.CurrentClassName().ok().map(|class| class.to_string()),
            is_password: element.CurrentIsPassword().is_ok_and(|yes| yes.as_bool()),
            selection: selected_text(&element),
        });
        if initialized {
            CoUninitialize();
        }
        focused.unwrap_or_default()
    }
}

unsafe fn focused_element() -> Option<IUIAutomationElement> {
    unsafe {
        let automation: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).ok()?;
        // an app that hangs would hold us for 20 seconds by default
        if let Ok(limits) = automation.cast::<IUIAutomation2>() {
            let _ = limits.SetConnectionTimeout(ANSWER_TIMEOUT_MS);
            let _ = limits.SetTransactionTimeout(ANSWER_TIMEOUT_MS);
        }
        automation.GetFocusedElement().ok()
    }
}

unsafe fn selected_text(element: &IUIAutomationElement) -> Option<String> {
    unsafe {
        let pattern: IUIAutomationTextPattern = element.GetCurrentPatternAs(UIA_TextPatternId).ok()?;
        let ranges = pattern.GetSelection().ok()?;
        let mut parts = Vec::new();
        for i in 0..ranges.Length().ok()? {
            parts.push(ranges.GetElement(i).ok()?.GetText(-1).ok()?.to_string());
        }
        let text = parts.join("\n");
        (!text.trim().is_empty()).then_some(text)
    }
}

fn copy_selection(focused_class: Option<&str>) -> Result<String, Unread> {
    // Ctrl+Alt+C would do something else than copy
    if !wait_for_release() {
        return Err(Unread::Nothing);
    }
    let previous = Snapshot::take().ok_or(Unread::ClipboardInUse)?;
    let _own = own_changes::Guard::new();
    let before = unsafe { GetClipboardSequenceNumber() };
    send_copy(copy_key(foreground_class().as_deref(), focused_class));

    let deadline = Instant::now() + COPY_TIMEOUT;
    while unsafe { GetClipboardSequenceNumber() } == before {
        if Instant::now() > deadline {
            return Err(Unread::Nothing);
        }
        sleep(Duration::from_millis(10));
    }
    let copied = Snapshot::take();
    // checked after the snapshot: by then the other app has finished writing
    let private = is_sensitive_clipboard();
    if let Err(e) = previous.restore() {
        log::error!("[Capture] Could not put the clipboard back: {e}");
    }
    let copied = copied.ok_or(Unread::ClipboardInUse)?;
    if private {
        return Err(Unread::Private);
    }
    if copied.is_unselected_line() {
        return Err(Unread::Nothing);
    }
    copied.text().filter(|text| !text.trim().is_empty()).ok_or(Unread::Nothing)
}

/// The shortcut's own keys are still down when it fires. False when they stay down.
fn wait_for_release() -> bool {
    let is_down = |key: VIRTUAL_KEY| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0;
    let deadline = Instant::now() + RELEASE_TIMEOUT;
    while [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN].into_iter().any(is_down) {
        if Instant::now() > deadline {
            return false;
        }
        sleep(Duration::from_millis(5));
    }
    true
}

fn foreground_class() -> Option<String> {
    let mut name = [0u16; 256];
    let len = unsafe { GetClassNameW(GetForegroundWindow(), &mut name) };
    (len > 0).then(|| String::from_utf16_lossy(&name[..len as usize]))
}

/// The key pressed with Ctrl to copy. In a terminal with nothing selected Ctrl+C stops the
/// running program, so terminals get Ctrl+Insert.
fn copy_key(window_class: Option<&str>, focused_class: Option<&str>) -> VIRTUAL_KEY {
    let terminal = matches!(
        window_class,
        Some("ConsoleWindowClass" | "CASCADIA_HOSTING_WINDOW_CLASS" | "mintty")
    ) || focused_class.is_some_and(|class| class.contains("xterm"));
    // Chromium names its elements only after the first question. Until then this could be
    // a terminal, and Ctrl+Insert copies everywhere in Chromium.
    let unknown =
        window_class == Some("Chrome_WidgetWin_1") && !focused_class.is_some_and(|class| class.contains("edit"));
    if terminal || unknown { VK_INSERT } else { VK_C }
}

fn send_copy(key: VIRTUAL_KEY) {
    let extended = if key == VK_INSERT { KEYEVENTF_EXTENDEDKEY } else { KEYBD_EVENT_FLAGS::default() };
    let inputs = [
        key_input(VK_CONTROL, KEYBD_EVENT_FLAGS::default()),
        key_input(key, extended),
        key_input(key, extended | KEYEVENTF_KEYUP),
        key_input(VK_CONTROL, KEYEVENTF_KEYUP),
    ];
    unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
}

fn key_input(key: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: key, dwFlags: flags, ..Default::default() } },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_terminal_never_gets_ctrl_c() {
        for class in ["ConsoleWindowClass", "CASCADIA_HOSTING_WINDOW_CLASS", "mintty"] {
            assert_eq!(copy_key(Some(class), None), VK_INSERT, "{class}");
        }
        // VS Code's terminal, before and after Chromium names its elements
        for focused in [None, Some("View"), Some(""), Some("Chrome_WidgetWin_1"), Some("xterm-helper-textarea")] {
            assert_eq!(copy_key(Some("Chrome_WidgetWin_1"), focused), VK_INSERT, "{focused:?}");
        }
        assert_eq!(copy_key(Some("Chrome_WidgetWin_1"), Some("native-edit-context")), VK_C);
        assert_eq!(copy_key(Some("OpusApp"), Some("_WwG")), VK_C);
    }
}
