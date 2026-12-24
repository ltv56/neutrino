use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;

use crate::core::capture::{clean_text, note_content, note_title, passage_block, with_thought, Source};
use crate::core::overlay::{Rect, Side};
use crate::database::repositories::{Collected, RewrittenNote, SavedCapture};
use crate::database::Database;
use crate::services::clipboard_monitor::load_config;
use crate::services::overlay;
use crate::services::selection::{self, Selection, Unread};

const CARD: &str = "capture-card";
/// The main window opens first.
const AFTER_START: Duration = Duration::from_secs(3);

static CURRENT_SESSION: Mutex<Option<Uuid>> = Mutex::new(None);
static CAPTURING: AtomicBool = AtomicBool::new(false);
static CARD_STATE: Mutex<CardState> = Mutex::new(CardState::EMPTY);
/// A passage that could not be saved, kept for the card's Try again and Copy text.
static UNSAVED: Mutex<Option<Passage>> = Mutex::new(None);
/// The window that had the keyboard before the card took it.
static CAME_FROM: AtomicIsize = AtomicIsize::new(0);
/// The window the card was opened over, 0 once the user has left it.
static OVER: AtomicIsize = AtomicIsize::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Notice {
    Saved {
        note_id: Uuid,
        session_id: String,
        session: String,
        words: usize,
        thought: String,
        /// The shortcut was pressed again: open the card and let the user type.
        open: bool,
    },
    Info { message: String },
    Failed,
}

#[derive(Clone)]
struct Passage {
    text: String,
    source: Source,
    /// Saved into the note of its source, not as a note of its own.
    collected: bool,
}

struct CardState {
    /// What the card points at. Kept when the card hides: a new notice can arrive at that moment.
    anchor: Rect,
    /// Where the card already is, so it does not jump when it grows.
    side: Option<Side>,
    notice: Option<Notice>,
    /// The passage of a `Saved` notice, until the card hides or the note is removed.
    saved: Option<Passage>,
}

impl CardState {
    const EMPTY: Self =
        Self { anchor: Rect { left: 0, top: 0, right: 0, bottom: 0 }, side: None, notice: None, saved: None };

    /// Pressing the shortcut again while the card is there must not save the same text twice.
    fn already_saved(&self, passage: &Passage) -> Option<Notice> {
        // the window title can change in between: "(1) Chat"
        let is_same = |saved: &Passage| saved.text == passage.text && saved.source.app == passage.source.app;
        let mut notice = self.notice.clone().filter(|_| self.saved.as_ref().is_some_and(is_same))?;
        if let Notice::Saved { open, .. } = &mut notice {
            *open = true;
        }
        Some(notice)
    }

    /// The passage and the thought last written under it, while the card is still about that note.
    fn written(&self, id: Uuid) -> Option<(&Passage, &str)> {
        match (&self.saved, &self.notice) {
            (Some(passage), Some(Notice::Saved { note_id, thought, .. })) if *note_id == id => Some((passage, thought)),
            _ => None,
        }
    }
}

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
    // the user is typing a thought
    if app.get_webview_window(CARD).is_some_and(|card| overlay::has_focus(&card)) {
        return;
    }
    if CAPTURING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let _done = Done;
        let reading = selection::read();
        let over = overlay::front();
        let notice = match reading.result.and_then(passage) {
            Ok(passage) => {
                let before = CARD_STATE.lock().unwrap().already_saved(&passage);
                before.unwrap_or_else(|| tauri::async_runtime::block_on(save(&app, passage)))
            }
            Err(reason) => {
                log::info!("[Capture] {reason}");
                Notice::Info { message: reason.to_string() }
            }
        };
        show_card(&app, notice, reading.anchor);
        OVER.store(over, Ordering::SeqCst);
        // the user can have gone before this window was known
        close_if_left(&app);
    });
}

/// The card stays on top of everything, so it must go when the user goes to another window.
fn close_if_left(app: &AppHandle) {
    let over = OVER.load(Ordering::SeqCst);
    let Some(card) = app.get_webview_window(CARD).filter(|_| over != 0) else { return };
    if overlay::left(&card, over) && OVER.swap(0, Ordering::SeqCst) != 0 {
        // the page closes it: a thought can still be waiting there
        let _ = app.emit_to(CARD, "capture-left", ());
    }
}

struct Done;

impl Drop for Done {
    fn drop(&mut self) {
        CAPTURING.store(false, Ordering::SeqCst);
    }
}

fn passage(selection: Selection) -> Result<Passage, Unread> {
    Ok(Passage {
        text: clean_text(&selection.text).ok_or(Unread::Nothing)?,
        source: Source::new(&selection.window.app_name, &selection.window.window_title),
        collected: false,
    })
}

/// The setting is read each time, so a change in Settings counts from the next passage.
fn one_note_per_source(app: &AppHandle) -> bool {
    crate::documents::storage::data_dir(app).is_ok_and(|dir| load_config(&dir).one_note_per_source)
}

async fn save(app: &AppHandle, mut passage: Passage) -> Notice {
    let session = *CURRENT_SESSION.lock().unwrap();
    let database = app.state::<Database>();
    let notes = database.notes();
    passage.collected = one_note_per_source(app);
    let result = if passage.collected {
        notes.collect_passage(session, &passage.source.note(), &passage_block(&passage.text, "")).await
    } else {
        let content = note_content(&passage.text, &passage.source, "");
        let saved = notes.save_capture(session, &note_title(&passage.text), &content).await;
        saved.map(|saved| Collected { saved, rewritten: None })
    };
    let saved = match result {
        Ok(Collected { saved, rewritten }) => {
            show_in_editor(app, rewritten);
            saved
        }
        Err(e) => {
            log::error!("[Capture] Not saved: {e}");
            *UNSAVED.lock().unwrap() = Some(passage);
            return Notice::Failed;
        }
    };
    log::info!("[Capture] Saved the selected text");
    reload_lists(app, &saved);
    let notice = Notice::Saved {
        note_id: saved.note_id,
        session_id: saved.session_id,
        session: saved.session_title,
        words: passage.text.split_whitespace().count(),
        thought: String::new(),
        open: false,
    };
    let mut card = CARD_STATE.lock().unwrap();
    card.notice = Some(notice.clone());
    card.saved = Some(passage);
    notice
}

/// Same event as the floating note: the main window reloads its lists.
fn reload_lists(app: &AppHandle, saved: &SavedCapture) {
    let _ = app.emit(
        "floating-note-saved",
        serde_json::json!({ "noteId": saved.note_id, "sessionId": saved.session_id }),
    );
}

/// The note can be open in the editor, which would write its old text back.
fn show_in_editor(app: &AppHandle, rewritten: Option<RewrittenNote>) {
    if let Some(RewrittenNote { id, title, content }) = rewritten {
        let _ = app.emit("capture-rewritten", serde_json::json!({ "noteId": id, "title": title, "content": content }));
    }
}

fn show_card(app: &AppHandle, notice: Notice, anchor: Rect) {
    {
        let mut card = CARD_STATE.lock().unwrap();
        card.anchor = anchor;
        card.side = None;
        if !matches!(notice, Notice::Saved { .. }) {
            card.saved = None;
        }
        card.notice = Some(notice.clone());
    }
    let shown = match app.get_webview_window(CARD) {
        Some(_) => app.emit_to(CARD, "capture-notice", notice),
        // a new page asks for the notice once it has loaded
        None => create_card(app),
    };
    if let Err(e) = shown {
        log::error!("[Capture] Could not show the card: {e}");
    }
}

fn create_card(app: &AppHandle) -> tauri::Result<()> {
    overlay::create(app, CARD, "capture-card.html", "Neutrino capture").map(|_| ())
}

/// Opens the hidden card before it is needed, else the first one comes 0.3 s late.
pub fn prepare_card(app: &AppHandle) {
    let watched = app.clone();
    if let Err(e) = overlay::on_front_change(app, move || close_if_left(&watched)) {
        log::warn!("[Capture] The card stays when another window opens: {e}");
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(AFTER_START);
        if app.get_webview_window(CARD).is_none()
            && let Err(e) = create_card(&app)
        {
            log::warn!("[Capture] The card is not ready yet: {e}");
        }
    });
}

#[tauri::command]
pub fn get_capture_notice() -> Option<Notice> {
    CARD_STATE.lock().unwrap().notice.clone()
}

/// The card calls this once it knows how large its text is.
#[tauri::command]
pub fn place_capture_card(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    let Some(card) = app.get_webview_window(CARD) else { return Ok(()) };
    let (anchor, side) = {
        let state = CARD_STATE.lock().unwrap();
        (state.anchor, state.side)
    };
    let size = (width.clamp(1.0, 800.0), height.clamp(1.0, 600.0));
    let side = overlay::show(&card, anchor, side, size).map_err(|e| e.to_string())?;
    let mut state = CARD_STATE.lock().unwrap();
    // a new passage can have arrived meanwhile
    if state.anchor == anchor {
        state.side = Some(side);
    }
    Ok(())
}

/// The card never takes the focus on its own, only when the user wants to type in it.
#[tauri::command]
pub fn focus_capture_card(app: AppHandle) -> Result<bool, String> {
    let Some(card) = app.get_webview_window(CARD) else { return Ok(false) };
    if let Some(window) = overlay::take_focus(&card).map_err(|e| e.to_string())? {
        CAME_FROM.store(window, Ordering::SeqCst);
    }
    Ok(overlay::has_focus(&card))
}

fn give_focus_back(app: &AppHandle) {
    if let Some(card) = app.get_webview_window(CARD) {
        overlay::give_focus_back(&card, CAME_FROM.load(Ordering::SeqCst));
    }
}

#[tauri::command]
pub fn hide_capture_card(app: AppHandle) -> Result<(), String> {
    forget_notice();
    let Some(card) = app.get_webview_window(CARD) else { return Ok(()) };
    give_focus_back(&app);
    overlay::hide(&card).map_err(|e| e.to_string())
}

fn forget_notice() {
    let mut card = CARD_STATE.lock().unwrap();
    card.notice = None;
    card.saved = None;
}

#[tauri::command]
pub async fn undo_capture(app: AppHandle, note_id: String) -> Result<(), String> {
    let id = Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;
    let rest = take_back(&app, id).await.inspect_err(|e| log::error!("[Capture] Not removed: {e}"))?;
    forget_notice();
    give_focus_back(&app);
    match rest {
        Some(note) => show_in_editor(&app, Some(note)),
        None => tell_undone(&app, id),
    }
    Ok(())
}

/// Gives back the note when it holds other passages and stays.
async fn take_back(app: &AppHandle, id: Uuid) -> Result<Option<RewrittenNote>, String> {
    let written = CARD_STATE.lock().unwrap().written(id).map(|(passage, thought)| (passage.clone(), thought.to_string()));
    let (passage, thought) = written.ok_or("The card is about another passage")?;
    let database = app.state::<Database>();
    let notes = database.notes();
    if !passage.collected {
        return notes.undo_capture(id).await.map(|()| None).map_err(|e| e.to_string());
    }
    let (note, block) = (passage.source.note(), passage_block(&passage.text, &thought));
    if !thought.is_empty() {
        // the reader's own words: a copy goes to the trash, as with a note of its own
        let session = match &CARD_STATE.lock().unwrap().notice {
            Some(Notice::Saved { session_id, .. }) => Uuid::parse_str(session_id).ok(),
            _ => None,
        };
        let content = note_content(&passage.text, &passage.source, &thought);
        let copy = notes.save_capture(session, &note_title(&passage.text), &content).await.map_err(|e| e.to_string())?;
        notes.delete(copy.note_id).await.map_err(|e| e.to_string())?;
    }
    notes.take_out_passage(id, &note, &block).await.map_err(|e| e.to_string())
}

fn tell_undone(app: &AppHandle, id: Uuid) {
    let _ = app.emit("capture-undone", serde_json::json!({ "noteId": id }));
}

/// Writes the reader's thought under the passage.
#[tauri::command]
pub async fn set_capture_thought(app: AppHandle, note_id: String, thought: String) -> Result<(), String> {
    let id = Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;
    let thought = thought.split_whitespace().collect::<Vec<_>>().join(" ");
    let written = CARD_STATE.lock().unwrap().written(id).map(|(passage, before)| (passage.clone(), before.to_string()));
    let rewrite = |content: &str| {
        let written = written.as_ref().map(|(passage, before)| (passage.text.as_str(), before.as_str()));
        with_thought(content, written, &thought)
    };
    let rewritten = app.state::<Database>().notes().rewrite_capture(id, rewrite).await;
    let (title, content) = rewritten.map_err(|e| e.to_string()).and_then(|note| note.ok_or("The note is gone".into())).inspect_err(|e| {
        log::error!("[Capture] Thought not saved: {e}");
    })?;
    if let Some(Notice::Saved { note_id, thought: shown, .. }) = &mut CARD_STATE.lock().unwrap().notice
        && *note_id == id
    {
        *shown = thought;
    }
    give_focus_back(&app);
    show_in_editor(&app, Some(RewrittenNote { id, title, content }));
    Ok(())
}

/// Moves the saved passage to another session and says where it is now: in a note per source it changes notes.
#[tauri::command]
pub async fn move_capture(app: AppHandle, note_id: String, session_id: String) -> Result<Moved, String> {
    let id = Uuid::parse_str(&note_id).map_err(|e| e.to_string())?;
    let session = Uuid::parse_str(&session_id).map_err(|e| e.to_string())?;
    let moved = move_to(&app, id, session).await.inspect_err(|e| log::error!("[Capture] Not moved: {e}"))?;
    if let Some(Notice::Saved { note_id, session_id, session, .. }) = &mut CARD_STATE.lock().unwrap().notice
        && *note_id == id
    {
        *note_id = moved.note_id;
        session_id.clone_from(&moved.session_id);
        session.clone_from(&moved.session_title);
    }
    reload_lists(&app, &moved);
    Ok(Moved { note_id: moved.note_id, session: moved.session_title })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Moved {
    note_id: Uuid,
    session: String,
}

async fn move_to(app: &AppHandle, id: Uuid, session: Uuid) -> Result<SavedCapture, String> {
    let written = CARD_STATE.lock().unwrap().written(id).map(|(passage, thought)| (passage.clone(), thought.to_string()));
    // an old id must not move a whole note of collected passages
    let (passage, thought) = written.ok_or("The card is about another passage")?;
    let database = app.state::<Database>();
    let notes = database.notes();
    if !passage.collected {
        let moved = notes.move_note(id, session).await.map_err(|e| e.to_string())?;
        return Ok(SavedCapture { note_id: id, session_id: session.to_string(), session_title: moved.session_title });
    }
    let block = passage_block(&passage.text, &thought);
    let (moved, rest) = notes.move_passage(id, session, &passage.source.note(), &block).await.map_err(|e| e.to_string())?;
    match rest {
        Some(note) => show_in_editor(app, Some(note)),
        None => tell_undone(app, id),
    }
    show_in_editor(app, moved.rewritten);
    Ok(moved.saved)
}

#[tauri::command]
pub async fn retry_capture(app: AppHandle) -> Notice {
    let unsaved = UNSAVED.lock().unwrap().take();
    match unsaved {
        Some(passage) => save(&app, passage).await,
        None => Notice::Info { message: Unread::Nothing.to_string() },
    }
}

#[tauri::command]
pub fn copy_unsaved_capture() -> Result<(), String> {
    let text = UNSAVED.lock().unwrap().as_ref().map(|passage| passage.text.clone());
    let text = text.ok_or("Nothing to copy")?;
    arboard::Clipboard::new().and_then(|mut clipboard| clipboard.set_text(text)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn passage(text: &str) -> Passage {
        Passage { text: text.into(), source: Source::new("chrome.exe", "Paper - Google Chrome"), collected: false }
    }

    #[test]
    fn the_same_text_is_saved_once_while_its_card_is_there() {
        let id = Uuid::new_v4();
        let notice = Notice::Saved {
            note_id: id,
            session_id: "s".into(),
            session: "Thesis".into(),
            words: 2,
            thought: "Why?".into(),
            open: false,
        };
        let shown = CardState { notice: Some(notice), saved: Some(passage("one two")), ..CardState::EMPTY };
        assert!(matches!(shown.already_saved(&passage("one two")), Some(Notice::Saved { open: true, .. })));
        assert!(shown.written(id).is_some_and(|(saved, thought)| saved.text == "one two" && thought == "Why?"));
        assert!(shown.written(Uuid::new_v4()).is_none());
        let renamed = Passage { source: Source::new("chrome.exe", "(1) Paper - Google Chrome"), ..passage("one two") };
        assert!(shown.already_saved(&renamed).is_some());
        assert!(shown.already_saved(&passage("three")).is_none());
        assert!(CardState::EMPTY.already_saved(&passage("one two")).is_none());
        let failed = CardState { notice: Some(Notice::Failed), ..CardState::EMPTY };
        assert!(failed.already_saved(&passage("one two")).is_none());
    }
}
