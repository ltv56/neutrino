mod session;
mod document;
mod note;
mod note_trash;
mod note_capture;
mod note_inbox;
mod note_move;
mod note_source;
mod highlight_trash;
mod trash;
mod reading_event;
mod session_document;
mod note_link;
mod folder;
mod document_page;
mod paper_reference;

pub use session::SessionRepository;
pub(crate) use session::QUICK_NOTES_TITLE;
pub use document::{DocumentRepository, DocumentScope, Paper};
pub use note::NoteRepository;
pub use note_capture::SavedCapture;
pub(crate) use note_capture::free_title;
pub use note_inbox::InboxItem;
pub use note_move::{MovedNote, NotePlace};
pub use note_source::{Collected, RewrittenNote};
pub use highlight_trash::Removal;
pub use trash::{TrashItem, TrashRepository};
pub use reading_event::ReadingEventRepository;
pub use session_document::SessionDocumentRepository;
pub use note_link::NoteLinkRepository;
pub use folder::FolderRepository;
pub use document_page::{DocumentPageRepository, PageHit, PageText};
pub use paper_reference::{CitingPaper, PaperReference, PaperReferenceRepository};

// Re-export common types
pub(crate) use super::errors::DatabaseError;
pub(crate) type DbResult<T> = Result<T, DatabaseError>;
