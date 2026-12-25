use super::{Bundle, HighlightRow, NoteRow, PaperRow};
use crate::database::repositories::{DbResult, QUICK_NOTES_TITLE, SessionRepository, free_title};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::{Sqlite, SqliteConnection, Transaction};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

/// For an item that is in the app with other text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OnDifferent {
    Keep,
    Both,
    Replace,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
pub struct MergeReport {
    pub new_sessions: usize,
    pub new_papers: usize,
    pub new_notes: usize,
    pub new_highlights: usize,
    pub same: usize,
    /// Their titles here
    pub different_notes: Vec<String>,
    /// The paper of each
    pub different_highlights: Vec<String>,
    /// Left in the Trash: restoring there brings back the newer state
    pub in_trash: usize,
    /// Papers whose PDF is neither in the app nor in the export
    pub missing_papers: Vec<String>,
    /// Of the papers above and of papers in the Trash
    pub waiting_highlights: usize,
}

type Ids = HashMap<String, String>;

enum Place {
    Here(String),
    Trashed,
    Absent,
}

/// Adds what the app does not have. Run it again with the same file and nothing changes.
/// `pdfs` holds the stored file for each content hash. A dry run is this in a transaction that is rolled back.
pub async fn merge(tx: &mut Transaction<'_, Sqlite>, bundle: &Bundle, pdfs: &HashMap<String, PathBuf>, on: OnDifferent) -> DbResult<MergeReport> {
    let mut report = MergeReport::default();
    let sessions = merge_sessions(tx, bundle, &mut report).await?;
    let folders = merge_folders(tx, bundle, &sessions).await?;
    let (papers, renamed) = merge_papers(tx, bundle, pdfs, &sessions, &mut report).await?;
    merge_notes(tx, bundle, (&sessions, &folders, &papers), &renamed, on, &mut report).await?;
    // A note without a session is listed nowhere.
    SessionRepository::adopt_orphan_notes_in_tx(tx).await?;
    merge_highlights(tx, bundle, &sessions, &papers, on, &mut report).await?;
    Ok(report)
}

/// Content hashes of the papers that need their PDF copied in.
pub async fn papers_not_here(conn: &mut SqliteConnection, bundle: &Bundle) -> DbResult<Vec<String>> {
    let mut hashes = Vec::new();
    for paper in &bundle.papers {
        if let (Place::Absent, Some(hash)) = (find_paper(conn, paper).await?, &paper.doc_hash)
            && !hashes.contains(hash)
        {
            hashes.push(hash.clone());
        }
    }
    Ok(hashes)
}

async fn merge_sessions(conn: &mut SqliteConnection, bundle: &Bundle, report: &mut MergeReport) -> DbResult<Ids> {
    let mut ids = Ids::new();
    for s in &bundle.sessions {
        // every computer has its own Quick Notes, and there must be one
        let here: Option<String> =
            sqlx::query_scalar("SELECT id FROM research_sessions WHERE id = ?1 OR (title = ?2 AND ?2 = ?3) ORDER BY id = ?1 DESC LIMIT 1")
                .bind(&s.id)
                .bind(&s.title)
                .bind(QUICK_NOTES_TITLE)
                .fetch_optional(&mut *conn)
                .await?;
        if here.is_none() {
            sqlx::query("INSERT INTO research_sessions (id, title, goal, phase, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
                .bind(&s.id)
                .bind(&s.title)
                .bind(&s.goal)
                .bind(&s.phase)
                .bind(&s.created_at)
                .bind(&s.updated_at)
                .execute(&mut *conn)
                .await?;
            report.new_sessions += 1;
        }
        ids.insert(s.id.clone(), here.unwrap_or_else(|| s.id.clone()));
    }
    Ok(ids)
}

async fn merge_folders(conn: &mut SqliteConnection, bundle: &Bundle, sessions: &Ids) -> DbResult<Ids> {
    let mut ids = Ids::new();
    let mut waiting: Vec<_> = bundle.folders.iter().collect();
    // parents first; `check` made sure there is no loop, so every round places at least one
    while !waiting.is_empty() {
        let (ready, later): (Vec<_>, Vec<_>) = waiting
            .iter()
            .copied()
            .partition(|f| !waiting.iter().any(|w| Some(&w.id) == f.parent_folder_id.as_ref()));
        if ready.is_empty() {
            break;
        }
        for f in ready {
            let session = f.session_id.as_ref().and_then(|id| sessions.get(id));
            let parent = f.parent_folder_id.as_ref().and_then(|id| ids.get(id));
            let here: Option<String> = sqlx::query_scalar(
                "SELECT id FROM folders WHERE id = ?1 OR (name = ?2 AND parent_folder_id IS ?3 AND session_id IS ?4)
                 ORDER BY id = ?1 DESC LIMIT 1",
            )
            .bind(&f.id)
            .bind(&f.name)
            .bind(parent)
            .bind(session)
            .fetch_optional(&mut *conn)
            .await?;
            if here.is_none() {
                sqlx::query("INSERT INTO folders (id, name, parent_folder_id, session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
                    .bind(&f.id)
                    .bind(&f.name)
                    .bind(parent)
                    .bind(session)
                    .bind(&f.created_at)
                    .bind(&f.updated_at)
                    .execute(&mut *conn)
                    .await?;
            }
            ids.insert(f.id.clone(), here.unwrap_or_else(|| f.id.clone()));
        }
        waiting = later;
    }
    Ok(ids)
}

async fn find_paper(conn: &mut SqliteConnection, paper: &PaperRow) -> DbResult<Place> {
    let here: Option<String> = sqlx::query_scalar(
        "SELECT id FROM live_documents WHERE id = ?1 OR doc_hash = ?2 ORDER BY id = ?1 DESC, created_at LIMIT 1",
    )
    .bind(&paper.id)
    .bind(&paper.doc_hash)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(id) = here {
        return Ok(Place::Here(id));
    }
    let trashed: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM documents WHERE id = ?1 OR doc_hash = ?2)")
        .bind(&paper.id)
        .bind(&paper.doc_hash)
        .fetch_one(&mut *conn)
        .await?;
    Ok(if trashed { Place::Trashed } else { Place::Absent })
}

/// Also returns the papers that have another title here, as (title in the export, title here).
async fn merge_papers(
    conn: &mut SqliteConnection,
    bundle: &Bundle,
    pdfs: &HashMap<String, PathBuf>,
    sessions: &Ids,
    report: &mut MergeReport,
) -> DbResult<(Ids, Vec<(String, String)>)> {
    let mut ids = Ids::new();
    let mut renamed = Vec::new();
    for p in &bundle.papers {
        match find_paper(conn, p).await? {
            Place::Here(id) => {
                let title: String =
                    sqlx::query_scalar("SELECT title FROM documents WHERE id = ?").bind(&id).fetch_one(&mut *conn).await?;
                if title != p.title {
                    renamed.push((p.title.clone(), title));
                }
                report.same += 1;
                ids.insert(p.id.clone(), id);
            }
            Place::Trashed => report.in_trash += 1,
            Place::Absent => {
                let Some(file) = p.doc_hash.as_ref().and_then(|hash| pdfs.get(hash)) else {
                    report.missing_papers.push(p.title.clone());
                    continue;
                };
                sqlx::query(
                    "INSERT INTO documents (id, title, file_path, content_type, metadata, reading_progress, doc_hash, doi, arxiv_id,
                                            paper_title, created_at, updated_at)
                     VALUES (?, ?, ?, 'pdf', ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&p.id)
                .bind(&p.title)
                .bind(file.to_string_lossy().into_owned())
                .bind(&p.metadata)
                .bind(p.reading_progress)
                .bind(&p.doc_hash)
                .bind(&p.doi)
                .bind(&p.arxiv_id)
                .bind(&p.paper_title)
                .bind(&p.created_at)
                .bind(&p.updated_at)
                .execute(&mut *conn)
                .await?;
                report.new_papers += 1;
                ids.insert(p.id.clone(), p.id.clone());
            }
        }
    }
    for s in &bundle.session_papers {
        if let (Some(session), Some(paper)) = (sessions.get(&s.session_id), ids.get(&s.document_id)) {
            sqlx::query("INSERT OR IGNORE INTO session_documents (session_id, document_id, added_at, notes) VALUES (?, ?, ?, ?)")
                .bind(session)
                .bind(paper)
                .bind(&s.added_at)
                .bind(&s.notes)
                .execute(&mut *conn)
                .await?;
        }
    }
    Ok((ids, renamed))
}

async fn is_trashed(conn: &mut SqliteConnection, id: &str) -> DbResult<bool> {
    Ok(sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM trash WHERE id = ?)").bind(id).fetch_one(conn).await?)
}

async fn merge_notes(
    conn: &mut SqliteConnection,
    bundle: &Bundle,
    (sessions, folders, papers): (&Ids, &Ids, &Ids),
    renamed: &[(String, String)],
    on: OnDifferent,
    report: &mut MergeReport,
) -> DbResult<()> {
    let mut written = HashSet::new();
    for source in &bundle.notes {
        let mut n = source.clone();
        n.session_id = n.session_id.and_then(|id| sessions.get(&id).cloned());
        n.folder_id = n.folder_id.and_then(|id| folders.get(&id).cloned());
        n.document_id = n.document_id.map(|id| papers.get(&id).cloned().unwrap_or(id));
        for (from, to) in renamed {
            n.content = relink(&n.content, from, to);
        }

        let here: Option<(String, String, Option<String>)> =
            sqlx::query_as("SELECT title, content, tags FROM notes WHERE id = ?").bind(&n.id).fetch_optional(&mut *conn).await?;
        let Some((title, content, tags)) = here else {
            if is_trashed(conn, &n.id).await? {
                report.in_trash += 1;
                continue;
            }
            insert_note(conn, &n).await?;
            report.new_notes += 1;
            written.insert(n.id);
            continue;
        };
        // only the title differs: it was renamed here, and links here use that name
        if content == n.content && tags == n.tags {
            report.same += 1;
            continue;
        }
        let copy = copy_id(&n);
        let has_copy: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM notes WHERE id = ?)").bind(&copy).fetch_one(&mut *conn).await?;
        if has_copy || is_trashed(conn, &copy).await? {
            report.same += 1;
            continue;
        }
        report.different_notes.push(title);
        match on {
            OnDifferent::Keep => {}
            OnDifferent::Both => {
                n.id = copy;
                n.title = format!("{} (imported)", n.title);
                insert_note(conn, &n).await?;
            }
            OnDifferent::Replace => {
                sqlx::query("UPDATE notes SET content = ?, tags = ?, updated_at = ? WHERE id = ?")
                    .bind(&n.content)
                    .bind(&n.tags)
                    .bind(Utc::now().to_rfc3339())
                    .bind(&n.id)
                    .execute(&mut *conn)
                    .await?;
                sqlx::query("DELETE FROM note_links WHERE source_note_id = ?").bind(&n.id).execute(&mut *conn).await?;
                written.insert(n.id);
            }
        }
    }
    merge_links(conn, bundle, papers, &written).await
}

async fn insert_note(conn: &mut SqliteConnection, n: &NoteRow) -> DbResult<()> {
    let title = match &n.session_id {
        Some(session) => free_title(conn, session, &n.title).await?,
        None => n.title.clone(),
    };
    sqlx::query(
        "INSERT INTO notes (id, session_id, document_id, folder_id, title, content, note_type, position, tags, capture_source,
                            sorted_at, created_at, updated_at)
         VALUES (?1, ?2, (SELECT id FROM documents WHERE id = ?3), (SELECT id FROM folders WHERE id = ?4 AND session_id IS ?2),
                 ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
    )
    .bind(&n.id)
    .bind(&n.session_id)
    .bind(&n.document_id)
    .bind(&n.folder_id)
    .bind(title)
    .bind(&n.content)
    .bind(&n.note_type)
    .bind(&n.position)
    .bind(&n.tags)
    .bind(&n.capture_source)
    .bind(&n.sorted_at)
    .bind(&n.created_at)
    .bind(&n.updated_at)
    .execute(conn)
    .await?;
    Ok(())
}

/// Links of the notes just written, and links that were already here and waited for one of them.
async fn merge_links(conn: &mut SqliteConnection, bundle: &Bundle, papers: &Ids, written: &HashSet<String>) -> DbResult<()> {
    for l in bundle.note_links.iter().filter(|l| written.contains(&l.source_note_id)) {
        let paper = l.target_document_id.as_ref().map(|id| papers.get(id).unwrap_or(id));
        sqlx::query(
            "INSERT OR IGNORE INTO note_links (id, source_note_id, target_note_id, target_document_id, source_position, target_position,
                                               link_type, link_text, resolved, context, created_at, updated_at)
             SELECT ?1, ?2, t.note, t.paper, ?5, ?6, ?7, ?8, t.note IS NOT NULL OR t.paper IS NOT NULL, ?9, ?10, ?11
             FROM (SELECT (SELECT id FROM notes WHERE id = ?3) AS note, (SELECT id FROM documents WHERE id = ?4) AS paper) AS t",
        )
        .bind(&l.id)
        .bind(&l.source_note_id)
        .bind(&l.target_note_id)
        .bind(paper)
        .bind(&l.source_position)
        .bind(&l.target_position)
        .bind(&l.link_type)
        .bind(&l.link_text)
        .bind(&l.context)
        .bind(&l.created_at)
        .bind(&l.updated_at)
        .execute(&mut *conn)
        .await?;
    }
    let now = Utc::now().to_rfc3339();
    for id in written {
        sqlx::query(
            "UPDATE note_links SET target_note_id = ?1, target_document_id = NULL, resolved = 1, updated_at = ?2
             WHERE resolved = 0 AND link_type != 'document' AND TRIM(link_text) != ''
               AND LOWER(link_text) IN (SELECT LOWER(title) FROM notes WHERE id = ?1
                                                         UNION SELECT LOWER(title) || '.md' FROM notes WHERE id = ?1)",
        )
        .bind(id)
        .bind(&now)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

async fn merge_highlights(
    conn: &mut SqliteConnection,
    bundle: &Bundle,
    sessions: &Ids,
    papers: &Ids,
    on: OnDifferent,
    report: &mut MergeReport,
) -> DbResult<()> {
    for h in &bundle.highlights {
        let Some(paper) = papers.get(&h.document_id) else {
            report.waiting_highlights += 1;
            continue;
        };
        let here: Option<(Option<String>, Option<String>)> =
            sqlx::query_as("SELECT note, metadata FROM reading_events WHERE id = ?").bind(&h.id).fetch_optional(&mut *conn).await?;
        let Some((note, metadata)) = here else {
            if is_trashed(conn, &h.id).await? {
                report.in_trash += 1;
                continue;
            }
            insert_highlight(conn, h, paper, h.session_id.as_ref().and_then(|id| sessions.get(id))).await?;
            report.new_highlights += 1;
            continue;
        };
        let (mine, theirs) = (note.as_deref().unwrap_or("").trim(), h.note.as_deref().unwrap_or("").trim());
        let is_same_color = color(metadata.as_deref()) == color(h.metadata.as_deref());
        // "Both" put their comment under mine: that is not a new difference
        if (mine == theirs && is_same_color) || (on == OnDifferent::Both && mine.contains(theirs)) {
            report.same += 1;
            continue;
        }
        let title = sqlx::query_scalar("SELECT title FROM documents WHERE id = ?").bind(paper).fetch_one(&mut *conn).await?;
        report.different_highlights.push(title);
        let (note, metadata) = match on {
            OnDifferent::Keep => continue,
            OnDifferent::Both if mine.is_empty() => (Some(theirs.to_string()), metadata),
            OnDifferent::Both => (Some(format!("{mine}\n\n{theirs}")), metadata),
            OnDifferent::Replace => (h.note.clone(), h.metadata.clone()),
        };
        sqlx::query("UPDATE reading_events SET note = ?, metadata = ? WHERE id = ?")
            .bind(note)
            .bind(metadata)
            .bind(&h.id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

async fn insert_highlight(conn: &mut SqliteConnection, h: &HighlightRow, paper: &str, session: Option<&String>) -> DbResult<()> {
    sqlx::query(
        "INSERT INTO reading_events (id, document_id, event_type, page_number, position_data, content, note, metadata, linked_note_id,
                                     session_id, anchor_json, doc_hash, created_at, updated_at)
         VALUES (?, ?, 'highlight', ?, ?, ?, ?, ?, (SELECT id FROM notes WHERE id = ?), ?, ?, ?, ?, ?)",
    )
    .bind(&h.id)
    .bind(paper)
    .bind(h.page_number)
    .bind(&h.position_data)
    .bind(&h.content)
    .bind(&h.note)
    .bind(&h.metadata)
    .bind(&h.linked_note_id)
    .bind(session)
    .bind(&h.anchor_json)
    .bind(&h.doc_hash)
    .bind(&h.created_at)
    .bind(&h.updated_at)
    .execute(conn)
    .await?;
    Ok(())
}

fn color(metadata: Option<&str>) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(metadata?).ok()?;
    Some(value.get("color")?.as_str()?.to_lowercase())
}

/// The same text always gets the same id, so importing twice makes one copy.
fn copy_id(n: &NoteRow) -> String {
    let text = format!("{}\0{}\0{}", n.id, n.content, n.tags.as_deref().unwrap_or(""));
    let hash = crate::core::hash::sha256_hex(&mut text.as_bytes()).unwrap_or_default();
    let mut bytes = [0u8; 16];
    for (i, byte) in bytes.iter_mut().enumerate() {
        *byte = hash.get(i * 2..i * 2 + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).unwrap_or(0);
    }
    uuid::Builder::from_random_bytes(bytes).into_uuid().to_string()
}

/// Links name a paper by its title, which can be another one here.
fn relink(content: &str, from: &str, to: &str) -> String {
    let mut out = String::with_capacity(content.len());
    let mut rest = content;
    let start = format!("[[doc:{from}");
    while let Some(at) = rest.find(&start) {
        let after = &rest[at + start.len()..];
        let is_whole = after.starts_with(['#', ']', '|', '\\']);
        out.push_str(&rest[..at]);
        out.push_str("[[doc:");
        out.push_str(if is_whole { to } else { from });
        rest = after;
    }
    out.push_str(rest);
    out
}
