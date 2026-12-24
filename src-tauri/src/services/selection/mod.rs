//! Reads the text selected in whatever app is in front.

#[cfg(target_os = "windows")]
mod clipboard;
#[cfg(target_os = "windows")]
mod windows;

use super::context_detection::WindowContext;
use crate::core::overlay::Rect;

/// What the shortcut found, and where on the screen: the selected text or else the mouse.
pub struct Reading {
    pub anchor: Rect,
    pub result: Result<Selection, Unread>,
}

#[derive(Debug)]
pub struct Selection {
    pub text: String,
    pub window: WindowContext,
}

/// The messages are shown to the user.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Unread {
    #[error("No text selected")]
    Nothing,
    #[error("In Neutrino, use Highlight or Quote to keep the page")]
    InNeutrino,
    #[error("Can’t read this window. It runs as administrator.")]
    Administrator,
    #[error("Passwords and private text are not saved")]
    Private,
    #[error("Let go of the shortcut keys, then try again")]
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    KeysHeld,
    #[error("Not saved. You went to another window.")]
    #[cfg_attr(not(target_os = "windows"), allow(dead_code))]
    WindowLeft,
    #[error("Can’t read this without losing what you copied")]
    ClipboardInUse,
    #[error("Not available on this system yet")]
    #[cfg_attr(target_os = "windows", allow(dead_code))]
    Unsupported,
}

/// Blocks while the other app answers, so call it on its own thread.
pub fn read() -> Reading {
    #[cfg(target_os = "windows")]
    return windows::read();
    #[cfg(not(target_os = "windows"))]
    Reading { anchor: Rect::default(), result: Err(Unread::Unsupported) }
}
