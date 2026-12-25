//! `neutrino.json`: what an export folder is restored from. The Markdown next to it is for people.

mod check;
mod merge;
mod read;
#[cfg(test)]
mod tests;

pub use check::parse_bundle;
pub use merge::{MergeReport, OnDifferent, merge, papers_not_here};
pub use read::{Parts, read_bundle};

use serde::{Deserialize, Serialize};
use sqlx::FromRow;

pub const FILE_NAME: &str = "neutrino.json";
const FORMAT: &str = "neutrino-export";
/// Raise it only when an older app would read the file wrong; a new optional field does not need that.
const VERSION: u32 = 1;

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
pub struct Bundle {
    pub format: String,
    pub version: u32,
    pub exported_at: String,
    #[serde(default)]
    pub sessions: Vec<SessionRow>,
    #[serde(default)]
    pub folders: Vec<FolderRow>,
    #[serde(default)]
    pub papers: Vec<PaperRow>,
    #[serde(default)]
    pub session_papers: Vec<SessionPaperRow>,
    #[serde(default)]
    pub notes: Vec<NoteRow>,
    #[serde(default)]
    pub highlights: Vec<HighlightRow>,
    #[serde(default)]
    pub note_links: Vec<NoteLinkRow>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct SessionRow {
    pub id: String,
    pub title: String,
    pub goal: Option<String>,
    pub phase: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct FolderRow {
    pub id: String,
    pub name: String,
    pub parent_folder_id: Option<String>,
    pub session_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// No file path: it means nothing on another computer and holds the user's name.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct PaperRow {
    pub id: String,
    pub title: String,
    pub metadata: Option<String>,
    pub reading_progress: i64,
    pub doc_hash: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub paper_title: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct SessionPaperRow {
    pub session_id: String,
    pub document_id: String,
    pub added_at: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct NoteRow {
    pub id: String,
    pub session_id: Option<String>,
    pub document_id: Option<String>,
    pub folder_id: Option<String>,
    pub title: String,
    pub content: String,
    pub note_type: String,
    pub position: Option<String>,
    pub tags: Option<String>,
    pub capture_source: Option<String>,
    pub sorted_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct HighlightRow {
    pub id: String,
    pub document_id: String,
    pub session_id: Option<String>,
    pub linked_note_id: Option<String>,
    pub page_number: i64,
    pub position_data: Option<String>,
    pub content: Option<String>,
    pub note: Option<String>,
    pub metadata: Option<String>,
    pub anchor_json: Option<String>,
    pub doc_hash: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, FromRow)]
pub struct NoteLinkRow {
    pub id: String,
    pub source_note_id: String,
    pub target_note_id: Option<String>,
    pub target_document_id: Option<String>,
    pub source_position: Option<String>,
    pub target_position: Option<String>,
    pub link_type: String,
    pub link_text: String,
    pub context: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}
