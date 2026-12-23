//! Reads the text selected in whatever app is in front.

#[cfg(target_os = "windows")]
mod clipboard;
#[cfg(target_os = "windows")]
mod windows;

use super::context_detection::WindowContext;

#[derive(Debug)]
pub struct Selection {
    pub text: String,
    pub window: WindowContext,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Unread {
    #[error("no text selected")]
    Nothing,
    #[error("Neutrino itself is in front")]
    InNeutrino,
    #[error("the app runs as administrator")]
    Administrator,
    #[error("a password field or text marked private")]
    Private,
    #[error("the clipboard content could not be kept safe")]
    ClipboardInUse,
    #[error("not supported on this system")]
    #[cfg_attr(target_os = "windows", allow(dead_code))]
    Unsupported,
}

/// Blocks while the other app answers, so call it on its own thread.
pub fn read() -> Result<Selection, Unread> {
    #[cfg(target_os = "windows")]
    return windows::read();
    #[cfg(not(target_os = "windows"))]
    Err(Unread::Unsupported)
}
