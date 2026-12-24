//! UI Automation first, because it leaves the clipboard alone. Apps that do not answer it
//! (PDFs in a browser, the first read in Chromium) get their copy shortcut instead.

use std::mem::size_of;
use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::core::Interface;
use windows::Win32::Foundation::{CloseHandle, HWND, POINT, RECT};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
use windows::Win32::System::Ole::SafeArrayDestroy;
use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_INFORMATION};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    CUIAutomation8, IUIAutomation, IUIAutomation2, IUIAutomationElement, IUIAutomationTextPattern,
    IUIAutomationTextRange, UIA_IsTextPatternAvailablePropertyId, UIA_TextPatternId,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_C, VK_CONTROL, VK_INSERT, VK_LWIN, VK_MENU,
    VK_RWIN, VK_SHIFT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId,
};

use super::clipboard::Snapshot;
use super::{Reading, Selection, Unread};
use crate::core::capture::{join_rows, splits_rows};
use crate::core::overlay::Rect;
use crate::services::clipboard_monitor::{is_sensitive_clipboard, own_changes};
use crate::services::context_detection::get_active_window_context;

const CHROMIUM: &str = "Chrome_WidgetWin_1";
const ANSWER_TIMEOUT_MS: u32 = 1000;
/// A page of 4,000 paragraphs needs about 2 s for its first answer.
const PAGE_TIMEOUT: Duration = Duration::from_millis(4000);
/// Chromium knows the text a moment before its place on the screen.
const PLACE_TIMEOUT: Duration = Duration::from_millis(300);
const MAX_CONTAINERS: usize = 8;
const COPY_TIMEOUT: Duration = Duration::from_millis(500);
/// For an app that says nothing is selected. A PDF or a drawn page can still have a selection.
const DOUBTFUL_COPY_TIMEOUT: Duration = Duration::from_millis(300);
const RELEASE_TIMEOUT: Duration = Duration::from_secs(5);

pub fn read() -> Reading {
    let front = unsafe { GetForegroundWindow() };
    let area = rect_of(front);
    let mut anchor = mouse_in(area);
    let result = read_selection(front, area, &mut anchor);
    Reading { anchor, result }
}

fn rect_of(window: HWND) -> Rect {
    let mut rect = RECT::default();
    let _ = unsafe { GetWindowRect(window, &mut rect) };
    from_windows(rect)
}

fn from_windows(rect: RECT) -> Rect {
    Rect { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
}

/// The mouse, moved into the window: after selecting with the keyboard it can be anywhere.
fn mouse_in(window: Rect) -> Rect {
    let mut mouse = POINT::default();
    let _ = unsafe { GetCursorPos(&mut mouse) };
    let x = mouse.x.min(window.right).max(window.left);
    let y = mouse.y.min(window.bottom).max(window.top);
    Rect { left: x, top: y, right: x, bottom: y }
}

fn read_selection(front: HWND, area: Rect, anchor: &mut Rect) -> Result<Selection, Unread> {
    let pid = foreground_pid();
    if pid == std::process::id() {
        return Err(Unread::InNeutrino);
    }
    let window = get_active_window_context().map_err(|_| Unread::Nothing)?;

    let focused = ask_focused_element();
    if focused.is_password {
        return Err(Unread::Private);
    }
    // a slow page gives time to go to another window, and then this text is not from `window`
    if unsafe { GetForegroundWindow() } != front {
        return Err(Unread::WindowLeft);
    }
    let text = match focused.selection {
        Some((text, pieces)) => {
            // lines scrolled out of view have a place too
            let place = pieces.iter().copied().reduce(Rect::union);
            if let Some(visible) = place.and_then(|place| place.inside(area)) {
                *anchor = visible;
            }
            if !splits_rows(&text, &pieces) {
                Ok(text)
            } else if let Some(rows) = join_rows(&text, &pieces) {
                Ok(rows)
            } else {
                copy_table(front, text, focused.class.as_deref())
            }
        }
        None => {
            let limit = if focused.answers { DOUBTFUL_COPY_TIMEOUT } else { COPY_TIMEOUT };
            copy_selection(front, focused.class.as_deref(), limit)
        }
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

/// The text and the places of its pieces on the screen.
type SelectedText = (String, Vec<Rect>);

#[derive(Default)]
struct Focused {
    class: Option<String>,
    is_password: bool,
    /// False when nothing around the focus can tell about its text.
    answers: bool,
    selection: Option<SelectedText>,
}

fn ask_focused_element() -> Focused {
    unsafe {
        let initialized = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
        let focused = automation().map(|automation| {
            let asked = Instant::now();
            let mut answered = None;
            loop {
                let focused = focused_element(&automation).unwrap_or_default();
                let window_class = foreground_class();
                let is_final = match &focused.selection {
                    Some((_, places)) if places.is_empty() && window_class.as_deref() == Some(CHROMIUM) => {
                        answered.get_or_insert_with(Instant::now).elapsed() > PLACE_TIMEOUT
                    }
                    None if !focused.answers
                        && is_page_starting(window_class.as_deref(), focused.class.as_deref()) =>
                    {
                        asked.elapsed() > PAGE_TIMEOUT
                    }
                    _ => true,
                };
                if is_final {
                    return focused;
                }
                sleep(Duration::from_millis(30));
            }
        });
        if initialized {
            CoUninitialize();
        }
        focused.unwrap_or_default()
    }
}

/// Chromium describes its page only after the first question. Until then the focus seems to be
/// on the window itself.
fn is_page_starting(window_class: Option<&str>, focused_class: Option<&str>) -> bool {
    window_class == Some(CHROMIUM) && focused_class.is_none_or(|class| class.starts_with("Chrome_"))
}

unsafe fn automation() -> Option<IUIAutomation> {
    unsafe {
        let automation: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER).ok()?;
        // an app that hangs would hold us for 20 seconds by default
        if let Ok(limits) = automation.cast::<IUIAutomation2>() {
            let _ = limits.SetConnectionTimeout(ANSWER_TIMEOUT_MS);
            let _ = limits.SetTransactionTimeout(ANSWER_TIMEOUT_MS);
        }
        Some(automation)
    }
}

unsafe fn focused_element(automation: &IUIAutomation) -> Option<Focused> {
    unsafe {
        let element = automation.GetFocusedElement().ok()?;
        let (answers, selection) = selection_around(automation, &element).unwrap_or_default();
        Some(Focused {
            class: element.CurrentClassName().ok().map(|class| class.to_string()),
            is_password: element.CurrentIsPassword().is_ok_and(|yes| yes.as_bool()),
            answers,
            selection,
        })
    }
}

/// The focus can be on something without text of its own, like a message in a chat page.
/// The page around it knows the selection.
unsafe fn selection_around(
    automation: &IUIAutomation,
    focused: &IUIAutomationElement,
) -> Option<(bool, Option<SelectedText>)> {
    unsafe {
        let has_text =
            automation.CreatePropertyCondition(UIA_IsTextPatternAvailablePropertyId, &VARIANT::from(true)).ok()?;
        let containers = automation.CreateTreeWalker(&has_text).ok()?;
        let mut container = containers.NormalizeElement(focused).ok();
        let answers = container.is_some();
        for _ in 0..MAX_CONTAINERS {
            let Some(element) = container else { break };
            if let Some(selection) = selected_text(automation, &element) {
                return Some((answers, Some(selection)));
            }
            container = containers.GetParentElement(&element).ok();
        }
        Some((answers, None))
    }
}

unsafe fn selected_text(automation: &IUIAutomation, element: &IUIAutomationElement) -> Option<SelectedText> {
    unsafe {
        let pattern: IUIAutomationTextPattern = element.GetCurrentPatternAs(UIA_TextPatternId).ok()?;
        let ranges = pattern.GetSelection().ok()?;
        let mut parts = Vec::new();
        let mut pieces = Vec::new();
        for i in 0..ranges.Length().ok()? {
            let range = ranges.GetElement(i).ok()?;
            parts.push(range.GetText(-1).ok()?.to_string());
            pieces.extend(places(automation, &range));
        }
        let text = parts.join("\n");
        (!text.trim().is_empty()).then_some((text, pieces))
    }
}

unsafe fn places(automation: &IUIAutomation, range: &IUIAutomationTextRange) -> Vec<Rect> {
    unsafe {
        let Ok(array) = range.GetBoundingRectangles() else { return Vec::new() };
        let mut first: *mut RECT = std::ptr::null_mut();
        let count = automation.SafeArrayToRectNativeArray(array, &mut first).unwrap_or(0);
        let mut rects = Vec::new();
        if !first.is_null() {
            rects.extend(std::slice::from_raw_parts(first, count.max(0) as usize).iter().copied().map(from_windows));
            CoTaskMemFree(Some(first.cast()));
        }
        let _ = SafeArrayDestroy(array);
        rects
    }
}

/// Copying keeps the rows of a table. When it fails, its loose cells are better than nothing.
fn copy_table(front: HWND, cells: String, focused_class: Option<&str>) -> Result<String, Unread> {
    match copy_selection(front, focused_class, COPY_TIMEOUT) {
        Err(Unread::Nothing | Unread::KeysHeld | Unread::WindowLeft | Unread::ClipboardInUse) => Ok(cells),
        copied => copied,
    }
}

fn copy_selection(front: HWND, focused_class: Option<&str>, limit: Duration) -> Result<String, Unread> {
    // Ctrl+Alt+C would do something else than copy
    if !wait_for_release() {
        return Err(Unread::KeysHeld);
    }
    let previous = Snapshot::take().ok_or(Unread::ClipboardInUse)?;
    let _own = own_changes::Guard::new();
    // the keys would copy, or do something else, in the window that is in front now
    if unsafe { GetForegroundWindow() } != front {
        return Err(Unread::WindowLeft);
    }
    let before = unsafe { GetClipboardSequenceNumber() };
    send_copy(copy_key(foreground_class().as_deref(), focused_class));

    let deadline = Instant::now() + limit;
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
        window_class == Some(CHROMIUM) && !focused_class.is_some_and(|class| class.contains("edit"));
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

    #[test]
    fn waits_only_for_a_page_that_has_not_answered_yet() {
        assert!(is_page_starting(Some(CHROMIUM), Some("Chrome_WidgetWin_1")));
        assert!(is_page_starting(Some(CHROMIUM), None));
        assert!(!is_page_starting(Some(CHROMIUM), Some("")));
        assert!(!is_page_starting(Some(CHROMIUM), Some("OmniboxViewViews")));
        assert!(!is_page_starting(Some("OpusApp"), None));
    }
}
