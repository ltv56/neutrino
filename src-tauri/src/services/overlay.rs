//! Small windows shown over other apps without taking the focus from them.

use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::core::overlay::{card_origin, card_side, is_elsewhere, Rect, Side};

const GAP: f64 = 8.0;

/// The window stays hidden until `show`.
pub fn create(app: &AppHandle, label: &str, page: &str, title: &str) -> tauri::Result<WebviewWindow> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .title(title)
        .inner_size(200.0, 34.0)
        // the system minimum is wider than a short message
        .min_inner_size(1.0, 1.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focusable(false)
        .focused(false)
        .visible(false)
        .build()
}

/// Shows the window next to `anchor`, on `side` when that is already chosen. Gives back the side it took.
/// `size` is in CSS pixels.
pub fn show(window: &WebviewWindow, anchor: Rect, side: Option<Side>, size: (f64, f64)) -> tauri::Result<Side> {
    let (x, y) = anchor.center();
    let monitor = match window.monitor_from_point(x.into(), y.into())? {
        Some(monitor) => monitor,
        None => window.primary_monitor()?.ok_or(tauri::Error::WindowNotFound)?,
    };
    let area = monitor.work_area();
    let screen = Rect {
        left: area.position.x,
        top: area.position.y,
        right: area.position.x + area.size.width as i32,
        bottom: area.position.y + area.size.height as i32,
    };
    // the frame below is measured at the scale of the monitor the window is on
    if window.current_monitor()?.is_none_or(|current| current.position() != monitor.position()) {
        platform::place(window, (screen.left, screen.top), None)?;
    }
    let (outer, inner) = (window.outer_size()?, window.inner_size()?);
    let (outer_at, inner_at) = (window.outer_position()?, window.inner_position()?);

    let scale = monitor.scale_factor();
    let size = ((size.0 * scale).ceil() as i32, (size.1 * scale).ceil() as i32);
    let gap = (GAP * scale) as i32;
    let side = side.unwrap_or_else(|| card_side(anchor, size.1, screen, gap));
    let (x, y) = card_origin(anchor, side, size, screen, gap);
    platform::place(
        window,
        (x - (inner_at.x - outer_at.x), y - (inner_at.y - outer_at.y)),
        Some((size.0 + (outer.width - inner.width) as i32, size.1 + (outer.height - inner.height) as i32)),
    )?;
    Ok(side)
}

/// The user went from the window `over` to another one, not to the card.
pub fn left(card: &WebviewWindow, over: isize) -> bool {
    is_elsewhere(front(), over, platform::handle(card))
}

pub use platform::{front, give_focus_back, has_focus, hide, on_front_change, take_focus};

/// Tauri's own show() activates the window, so this talks to Windows directly.
#[cfg(target_os = "windows")]
mod platform {
    use std::sync::OnceLock;

    use tauri::{AppHandle, WebviewWindow};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
    use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_MOUSE};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, SetForegroundWindow, SetWindowPos, ShowWindow, EVENT_SYSTEM_FOREGROUND, HWND_TOPMOST,
        SWP_NOACTIVATE, SWP_NOSIZE, SWP_SHOWWINDOW, SW_HIDE, WINEVENT_OUTOFCONTEXT,
    };

    static FRONT_CHANGED: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

    /// Calls `changed` on the main thread when another window comes to the front. Only the first call counts.
    pub fn on_front_change(app: &AppHandle, changed: impl Fn() + Send + Sync + 'static) -> tauri::Result<()> {
        unsafe extern "system" fn tell(_: HWINEVENTHOOK, _: u32, _: HWND, _: i32, _: i32, _: u32, _: u32) {
            if let Some(changed) = FRONT_CHANGED.get() {
                changed();
            }
        }
        if FRONT_CHANGED.set(Box::new(changed)).is_err() {
            return Ok(());
        }
        // Windows tells the thread that asked, and that one must read its messages
        app.run_on_main_thread(|| {
            let (event, flags) = (EVENT_SYSTEM_FOREGROUND, WINEVENT_OUTOFCONTEXT);
            if unsafe { SetWinEventHook(event, event, None, Some(tell), 0, 0, flags) }.is_invalid() {
                log::warn!("[Overlay] Windows will not say when another window comes to the front");
            }
        })
    }

    /// Moves the window. With a size it is shown too.
    pub fn place(window: &WebviewWindow, (x, y): (i32, i32), size: Option<(i32, i32)>) -> tauri::Result<()> {
        let flags = SWP_NOACTIVATE | if size.is_some() { SWP_SHOWWINDOW } else { SWP_NOSIZE };
        let (width, height) = size.unwrap_or_default();
        unsafe { SetWindowPos(window.hwnd()?, Some(HWND_TOPMOST), x, y, width, height, flags) }
            .map_err(|e| tauri::Error::Io(e.into()))
    }

    pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
        let _ = unsafe { ShowWindow(window.hwnd()?, SW_HIDE) };
        Ok(())
    }

    /// The window the user works in, 0 for none.
    pub fn front() -> isize {
        unsafe { GetForegroundWindow() }.0 as isize
    }

    pub fn handle(window: &WebviewWindow) -> isize {
        window.hwnd().map_or(0, |hwnd| hwnd.0 as isize)
    }

    pub fn has_focus(window: &WebviewWindow) -> bool {
        front() != 0 && front() == handle(window)
    }

    /// Lets the user type in the window. Gives back the window to return to, or None when it had the focus already.
    pub fn take_focus(window: &WebviewWindow) -> tauri::Result<Option<isize>> {
        if has_focus(window) {
            return Ok(None);
        }
        let before = front();
        // only the app that got the last input may take the focus, so give it one that does nothing
        // (from PowerToys FancyZones)
        let nothing = INPUT { r#type: INPUT_MOUSE, ..Default::default() };
        unsafe {
            SendInput(&[nothing], size_of::<INPUT>() as i32);
            if !SetForegroundWindow(window.hwnd()?).as_bool() {
                log::warn!("[Overlay] Windows did not let the card take the focus");
            }
        }
        Ok(Some(before))
    }

    /// Does nothing when the user already went somewhere else.
    pub fn give_focus_back(window: &WebviewWindow, to: isize) {
        if has_focus(window) {
            let _ = unsafe { SetForegroundWindow(HWND(to as *mut _)) };
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod platform {
    use tauri::{AppHandle, PhysicalPosition, PhysicalSize, WebviewWindow};

    pub fn on_front_change(_: &AppHandle, _: impl Fn() + Send + Sync + 'static) -> tauri::Result<()> {
        Ok(())
    }

    pub fn place(window: &WebviewWindow, (x, y): (i32, i32), size: Option<(i32, i32)>) -> tauri::Result<()> {
        window.set_position(PhysicalPosition::new(x, y))?;
        if let Some((width, height)) = size {
            window.set_size(PhysicalSize::new(width, height))?;
            window.show()?;
        }
        Ok(())
    }

    pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
        window.hide()
    }

    pub fn front() -> isize {
        0
    }

    pub fn handle(_: &WebviewWindow) -> isize {
        0
    }

    pub fn has_focus(window: &WebviewWindow) -> bool {
        window.is_focused().unwrap_or(false)
    }

    pub fn take_focus(window: &WebviewWindow) -> tauri::Result<Option<isize>> {
        window.set_focus().map(|_| None)
    }

    pub fn give_focus_back(_: &WebviewWindow, _: isize) {}
}
