use super::{Bundle, FORMAT, VERSION};
use chrono::{DateTime, NaiveDateTime};
use std::collections::HashMap;
use uuid::Uuid;

/// The file can be edited or damaged: one bad id or date would later stop a whole list from loading.
pub fn parse_bundle(bytes: &[u8]) -> Result<Bundle, String> {
    #[derive(serde::Deserialize)]
    struct Head {
        format: String,
        version: u32,
    }
    let head: Head = serde_json::from_slice(bytes).map_err(|_| "This folder isn't a Neutrino export.")?;
    if head.format != FORMAT {
        return Err("This folder isn't a Neutrino export.".into());
    }
    if head.version > VERSION {
        return Err("This export was created in a newer version of Neutrino. Update the app and try again.".into());
    }
    let bundle: Bundle = serde_json::from_slice(bytes).map_err(|e| format!("The export is damaged: {e}"))?;
    check(&bundle).map_err(|what| format!("The export is damaged: {what}"))?;
    Ok(bundle)
}

fn check(b: &Bundle) -> Result<(), String> {
    for s in &b.sessions {
        row("session", &s.id, &[&s.created_at, &s.updated_at])?;
    }
    for f in &b.folders {
        row("folder", &f.id, &[&f.created_at, &f.updated_at])?;
    }
    for p in &b.papers {
        row("paper", &p.id, &[&p.created_at, &p.updated_at])?;
        json("paper", &p.id, &[&p.metadata])?;
        if i32::try_from(p.reading_progress).is_err() {
            return Err(format!("paper {} has a bad page", p.id));
        }
    }
    for s in &b.session_papers {
        row("paper of a session", &s.document_id, &[&s.added_at])?;
    }
    for n in &b.notes {
        row("note", &n.id, &[&n.created_at, &n.updated_at])?;
        if let Some(at) = &n.sorted_at {
            row("note", &n.id, &[at])?;
        }
    }
    for h in &b.highlights {
        row("highlight", &h.id, &[&h.created_at, &h.updated_at])?;
        json("highlight", &h.id, &[&h.position_data, &h.metadata, &h.anchor_json])?;
        if !(1..=i64::from(i32::MAX)).contains(&h.page_number) {
            return Err(format!("highlight {} has a bad page", h.id));
        }
    }
    for l in &b.note_links {
        row("link", &l.id, &[&l.created_at, &l.updated_at])?;
    }
    folders_form_a_tree(b)
}

fn row(kind: &str, id: &str, dates: &[&str]) -> Result<(), String> {
    if Uuid::parse_str(id).is_err() {
        return Err(format!("a {kind} has a bad id"));
    }
    // SQLite's own datetime('now') is in old highlights
    let is_date = |d: &str| DateTime::parse_from_rfc3339(d).is_ok() || NaiveDateTime::parse_from_str(d, "%Y-%m-%d %H:%M:%S").is_ok();
    match dates.iter().all(|d| is_date(d)) {
        true => Ok(()),
        false => Err(format!("{kind} {id} has a bad date")),
    }
}

fn json(kind: &str, id: &str, fields: &[&Option<String>]) -> Result<(), String> {
    let is_json = |text: &str| serde_json::from_str::<serde::de::IgnoredAny>(text).is_ok();
    match fields.iter().filter_map(|f| f.as_deref()).all(is_json) {
        true => Ok(()),
        false => Err(format!("{kind} {id} cannot be read")),
    }
}

// A loop of folders would hang whatever walks up to the root
fn folders_form_a_tree(b: &Bundle) -> Result<(), String> {
    let parents: HashMap<&str, &str> =
        b.folders.iter().filter_map(|f| Some((f.id.as_str(), f.parent_folder_id.as_deref()?))).collect();
    for f in &b.folders {
        let mut at = f.id.as_str();
        let mut steps = 0;
        while let Some(parent) = parents.get(at) {
            at = parent;
            steps += 1;
            if steps > b.folders.len() {
                return Err(format!("folder {} is inside itself", f.id));
            }
        }
    }
    Ok(())
}
