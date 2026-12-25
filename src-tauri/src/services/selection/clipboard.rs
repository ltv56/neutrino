//! Keeps the clipboard as it was while a selection is copied through it.
//! All formats or nothing, like AutoHotkey's ClipboardAll: a partial copy would lose data.

use std::ptr::copy_nonoverlapping;
use std::thread::sleep;
use std::time::Duration;

use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, EnumClipboardFormats, GetClipboardData, OpenClipboard, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};

const UNICODE_TEXT: u32 = 13;
// two 4K screens copied as a picture are about 130 MB
const MAX_BYTES: usize = 256 << 20;

/// Clipboard content as (format, bytes).
pub struct Snapshot(Vec<(u32, Vec<u8>)>);

impl Snapshot {
    /// None when the content could not be put back in full.
    pub fn take() -> Option<Self> {
        Self::take_within(MAX_BYTES)
    }

    fn take_within(limit: usize) -> Option<Self> {
        let _open = Open::new()?;
        let mut saved = Vec::new();
        let (mut format, mut total, mut has_content) = (0, 0, false);
        loop {
            format = unsafe { EnumClipboardFormats(format) };
            if format == 0 {
                break;
            }
            has_content = true;
            if !is_memory(format) {
                continue;
            }
            let Some(bytes) = read_format(format, limit - total)? else { continue };
            total += bytes.len();
            saved.push((format, bytes));
        }
        (!has_content || !saved.is_empty()).then_some(Self(saved))
    }

    pub fn restore(&self) -> Result<(), String> {
        let _open = Open::new().ok_or("the clipboard is in use")?;
        unsafe { EmptyClipboard() }.map_err(|e| e.to_string())?;
        let mut result = Ok(());
        for (format, bytes) in &self.0 {
            // one refused format must not lose the others
            if let Err(e) = write_format(*format, bytes) {
                result = Err(e);
            }
        }
        result
    }

    pub fn text(&self) -> Option<String> {
        let (_, bytes) = self.0.iter().find(|(format, _)| *format == UNICODE_TEXT)?;
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .take_while(|unit| *unit != 0)
            .collect();
        Some(String::from_utf16_lossy(&units))
    }

    /// VS Code copies the whole line when nothing is selected, and says so in its own format.
    pub fn is_unselected_line(&self) -> bool {
        let marker: Vec<u8> =
            "\"isFromEmptySelection\":true".encode_utf16().flat_map(u16::to_le_bytes).collect();
        self.0
            .iter()
            .filter(|(format, _)| *format != UNICODE_TEXT)
            .any(|(_, bytes)| bytes.windows(marker.len()).any(|part| part == marker))
    }
}

struct Open;

impl Open {
    fn new() -> Option<Self> {
        // clipboard managers hold it for a moment after every change
        for _ in 0..20 {
            if unsafe { OpenClipboard(None) }.is_ok() {
                return Some(Self);
            }
            sleep(Duration::from_millis(10));
        }
        None
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

/// The other formats are GDI or private handles; Windows rebuilds bitmaps from the saved DIB.
fn is_memory(format: u32) -> bool {
    !matches!(format, 2 | 3 | 9 | 14 | 0x80 | 0x82 | 0x83 | 0x8E | 0x200..=0x3FF)
}

/// Outer None: larger than `limit`. Inner None: the format holds nothing readable.
fn read_format(format: u32, limit: usize) -> Option<Option<Vec<u8>>> {
    let Ok(handle) = (unsafe { GetClipboardData(format) }) else { return Some(None) };
    let memory = HGLOBAL(handle.0);
    let size = unsafe { GlobalSize(memory) };
    if size > limit {
        return None;
    }
    let source = unsafe { GlobalLock(memory) } as *const u8;
    if size == 0 || source.is_null() {
        return Some(None);
    }
    let bytes = unsafe { std::slice::from_raw_parts(source, size) }.to_vec();
    let _ = unsafe { GlobalUnlock(memory) };
    Some(Some(bytes))
}

fn write_format(format: u32, bytes: &[u8]) -> Result<(), String> {
    unsafe {
        let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).map_err(|e| e.to_string())?;
        let target = GlobalLock(memory) as *mut u8;
        if !target.is_null() {
            copy_nonoverlapping(bytes.as_ptr(), target, bytes.len());
            let _ = GlobalUnlock(memory);
            // Windows owns the memory once this succeeds
            if SetClipboardData(format, Some(HANDLE(memory.0))).is_ok() {
                return Ok(());
            }
        }
        let _ = GlobalFree(Some(memory));
        Err(format!("format {format} was refused"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::core::w;
    use windows::Win32::System::DataExchange::RegisterClipboardFormatW;
    use windows::Win32::System::StationsAndDesktops::{CreateWindowStationW, SetProcessWindowStation};

    /// A window station has its own clipboard, so the user's one is never touched.
    fn use_private_clipboard() {
        const ALL_ACCESS: u32 = 0x37F;
        let station = unsafe { CreateWindowStationW(None, 0, ALL_ACCESS, None) }.unwrap();
        unsafe { SetProcessWindowStation(station) }.unwrap();
    }

    fn utf16(text: &str) -> Vec<u8> {
        text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect()
    }

    #[test]
    #[ignore = "switches the window station of the whole process: run with --ignored --test-threads=1"]
    fn puts_back_every_format_or_refuses() {
        use_private_clipboard();
        let custom = unsafe { RegisterClipboardFormatW(w!("neutrino-test")) };
        Snapshot(vec![(UNICODE_TEXT, utf16("Tiếng Việt")), (custom, vec![1, 2, 3, 4])]).restore().unwrap();

        let saved = Snapshot::take().unwrap();
        Snapshot(vec![(UNICODE_TEXT, utf16("selection"))]).restore().unwrap();
        assert_eq!(Snapshot::take().unwrap().text().as_deref(), Some("selection"));
        saved.restore().unwrap();

        let after = Snapshot::take().unwrap();
        assert_eq!(after.text().as_deref(), Some("Tiếng Việt"));
        assert!(after.0.iter().any(|(format, bytes)| *format == custom && bytes.starts_with(&[1, 2, 3, 4])));

        assert!(Snapshot::take_within(4).is_none(), "too big to keep");
        Snapshot(Vec::new()).restore().unwrap();
        assert!(Snapshot::take_within(4).is_some(), "an empty clipboard has nothing to lose");
    }

    #[test]
    #[ignore = "switches the window station of the whole process: run with --ignored --test-threads=1"]
    fn only_our_own_changes_are_ignored() {
        use crate::services::clipboard_monitor::own_changes::{made_the_latest, Guard};
        use_private_clipboard();
        let copy = |text: &str| Snapshot(vec![(UNICODE_TEXT, utf16(text))]).restore().unwrap();
        copy("by the user");
        assert!(!made_the_latest());
        {
            let _own = Guard::new();
            copy("selection");
            assert!(made_the_latest());
            copy("by the user");
        }
        assert!(made_the_latest(), "the listener is told after we are done");
        copy("by the user again");
        assert!(!made_the_latest());
    }

    #[test]
    fn tells_a_copied_line_from_a_selection() {
        let vscode = |flag: &str| {
            let data = format!("{{\"version\":1,\"isFromEmptySelection\":{flag},\"mode\":\"rust\"}}");
            Snapshot(vec![(UNICODE_TEXT, utf16("a line\r\n")), (0xC123, utf16(&data))])
        };
        assert!(vscode("true").is_unselected_line());
        assert!(!vscode("false").is_unselected_line());
        // the same words selected as text
        assert!(!Snapshot(vec![(UNICODE_TEXT, utf16("\"isFromEmptySelection\":true"))]).is_unselected_line());
    }
}
