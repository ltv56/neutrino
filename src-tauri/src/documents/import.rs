//! PDF import deduplicated by content hash.
//!
//! The source file is hashed before anything is copied, so a duplicate leaves no orphan file.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use uuid::Uuid;

use crate::database::{models::Document, Database};
use crate::documents::{pdf::metadata::extract_metadata, storage::unique_pdf_path};

#[derive(Debug, Serialize)]
pub struct ImportOutcome {
    pub document: Document,
    pub created: bool,
    pub added_to_session: bool,
    pub restored: bool,
}

/// What to do when the only match for a PDF is in the Trash.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OnTrashed {
    Restore,
    New,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum ImportResult {
    Imported(Box<ImportOutcome>),
    Trashed { trashed_title: String },
}

pub(super) async fn hash_file(path: &Path) -> Result<String, String> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || {
        std::fs::File::open(&path).and_then(|mut f| crate::core::hash::sha256_hex(&mut f))
    })
    .await
    .map_err(|e| format!("Hash task failed: {}", e))?
    .map_err(|e| format!("Failed to read file: {}", e))
}

pub async fn import_pdf(
    db: &Database,
    docs_dir: &Path,
    source: &Path,
    session_id: Option<Uuid>,
    on_trashed: Option<OnTrashed>,
) -> Result<ImportResult, String> {
    let hash = hash_file(source).await?;

    let mut existing = db.documents().find_by_hash(&hash).await.map_err(|e| e.to_string())?;
    let mut restored = false;
    if existing.is_none()
        && let Some((id, title)) = db.documents().find_trashed_by_hash(&hash).await.map_err(|e| e.to_string())?
    {
        match on_trashed {
            None => return Ok(ImportResult::Trashed { trashed_title: title }),
            Some(OnTrashed::Restore) => {
                restored = true;
                db.documents().restore(id).await.map_err(|e| e.to_string())?;
                existing = db.documents().find_by_id(id).await.map_err(|e| e.to_string())?;
            }
            Some(OnTrashed::New) => {}
        }
    }
    let (document, created) = match existing {
        Some(doc) => {
            let stored = PathBuf::from(&doc.file_path);
            if !stored.exists() {
                if let Some(parent) = stored.parent() {
                    std::fs::create_dir_all(parent)
                        .map_err(|e| format!("Failed to create documents directory: {}", e))?;
                }
                let (from, to) = (source.to_path_buf(), stored);
                tokio::task::spawn_blocking(move || std::fs::copy(from, to))
                    .await
                    .map_err(|e| format!("Copy task failed: {}", e))?
                    .map_err(|e| format!("Failed to restore missing file: {}", e))?;
            }
            (doc, false)
        }
        None => (store_new(db, docs_dir, source, &hash).await?, true),
    };

    let added_to_session = match session_id {
        Some(sid) => db
            .session_documents()
            .ensure_in_session(sid, document.id)
            .await
            .map_err(|e| e.to_string())?,
        None => false,
    };

    Ok(ImportResult::Imported(Box::new(ImportOutcome { document, created, added_to_session, restored })))
}

/// Copy, read metadata and register; the copy is removed again if any step fails.
async fn store_new(db: &Database, docs_dir: &Path, source: &Path, hash: &str) -> Result<Document, String> {
    let file_name = source.file_name().and_then(|s| s.to_str()).ok_or("Invalid file name")?;
    std::fs::create_dir_all(docs_dir)
        .map_err(|e| format!("Failed to create documents directory: {}", e))?;
    let dest = unique_pdf_path(docs_dir, file_name);

    let (from, to) = (source.to_path_buf(), dest.clone());
    tokio::task::spawn_blocking(move || std::fs::copy(from, to))
        .await
        .map_err(|e| format!("Copy task failed: {}", e))?
        .map_err(|e| format!("Failed to copy file: {}", e))?;

    match register(db, &dest, source, hash).await {
        Ok(doc) => Ok(doc),
        Err(e) => {
            std::fs::remove_file(&dest).ok();
            Err(e)
        }
    }
}

async fn register(db: &Database, dest: &Path, source: &Path, hash: &str) -> Result<Document, String> {
    let dest_str = dest.to_string_lossy().to_string();
    let for_meta = dest_str.clone();
    let metadata = tokio::task::spawn_blocking(move || extract_metadata(for_meta))
        .await
        .map_err(|e| format!("Metadata task failed: {}", e))??;

    let title = metadata
        .title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string)
        .or_else(|| source.file_stem().map(|s| s.to_string_lossy().to_string()))
        .unwrap_or_else(|| "Untitled".to_string());
    let metadata_json = serde_json::to_string(&metadata).map_err(|e| e.to_string())?;

    let document = db
        .documents()
        .create_with_metadata(title, dest_str, "pdf".to_string(), Some(metadata_json))
        .await
        .map_err(|e| e.to_string())?;

    // not fatal: backfill_hashes retries on the next start
    if let Err(e) = db.documents().set_doc_hash(document.id, hash).await {
        log::warn!("[Import] could not store hash: {}", e);
    }
    Ok(document)
}

/// Removes the PDFs of documents that are gone for good; files outside `docs_dir` are not ours.
pub fn remove_managed_files(docs_dir: &Path, files: &[String]) {
    for file in files {
        let path = PathBuf::from(file);
        if path.starts_with(docs_dir) && path.exists()
            && let Err(e) = std::fs::remove_file(&path) {
                log::warn!("[Documents] Failed to remove stored PDF {}: {}", file, e);
            }
    }
}

/// Detects titles corrupted by earlier `from_utf8_lossy` / Latin-1 decoding of UTF-16 PDF strings.
pub fn looks_like_garbled_utf16(title: &str) -> bool {
    title.contains('\0')
        || title.contains('\u{FFFD}')
        || title.starts_with('\u{FEFF}')
        || title.starts_with("\u{00FE}\u{00FF}")
        || title.starts_with("\u{00FF}\u{00FE}")
}

/// One-time startup repair for previously imported PDFs whose titles still hold garbled UTF-16 bytes.
pub async fn repair_garbled_pdf_titles(db: &Database) {
    let docs = match db.documents().find_all().await {
        Ok(list) => list,
        Err(e) => {
            log::warn!("[Import] repair_garbled_pdf_titles: could not list documents: {}", e);
            return;
        }
    };

    for doc in docs {
        if !looks_like_garbled_utf16(&doc.title) {
            continue;
        }
        let path = PathBuf::from(&doc.file_path);
        if !path.exists() {
            continue;
        }
        let path_str = doc.file_path.clone();
        let meta = match tokio::task::spawn_blocking(move || extract_metadata(path_str)).await {
            Ok(Ok(m)) => m,
            _ => continue,
        };

        let next_title = meta
            .title
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty() && !looks_like_garbled_utf16(t))
            .map(str::to_string)
            .or_else(|| path.file_stem().map(|s| s.to_string_lossy().to_string()))
            .unwrap_or_else(|| "Untitled".to_string());

        let meta_json = serde_json::to_string(&meta).ok();
        let now = chrono::Utc::now().to_rfc3339();
        let res = sqlx::query(
            "UPDATE documents SET title = ?, metadata = COALESCE(?, metadata), updated_at = ? WHERE id = ?",
        )
        .bind(&next_title)
        .bind(&meta_json)
        .bind(&now)
        .bind(doc.id.to_string())
        .execute(db.pool())
        .await;

        if let Err(e) = res {
            log::warn!("[Import] Failed to repair title for {}: {}", doc.id, e);
        } else {
            log::info!("[Import] Repaired garbled PDF title for {} -> '{}'", doc.id, next_title);
        }
    }
}

/// Hash documents stored before hashes existed; failures are logged, never fatal.
pub async fn backfill_hashes(db: &Database) {
    let pending = match db.documents().ids_without_hash().await {
        Ok(p) => p,
        Err(e) => {
            log::warn!("[Import] backfill: could not list documents: {}", e);
            return;
        }
    };
    for (id, path) in pending {
        match hash_file(&PathBuf::from(&path)).await {
            Ok(hash) => {
                if let Err(e) = db.documents().set_doc_hash(id, &hash).await {
                    log::warn!("[Import] backfill: could not store hash for {}: {}", id, e);
                }
            }
            Err(e) => log::warn!("[Import] backfill: {} ({})", e, path),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pdf_bytes(title: Option<&str>) -> Vec<u8> {
        let mut objs: Vec<String> = vec![
            "<< /Type /Catalog /Pages 2 0 R >>".into(),
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".into(),
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>".into(),
        ];
        if let Some(t) = title {
            objs.push(format!("<< /Title ({}) >>", t));
        }
        let mut out = String::from("%PDF-1.4\n");
        let mut offsets = vec![];
        for (i, body) in objs.iter().enumerate() {
            offsets.push(out.len());
            out.push_str(&format!("{} 0 obj\n{}\nendobj\n", i + 1, body));
        }
        let xref = out.len();
        out.push_str(&format!("xref\n0 {}\n0000000000 65535 f \n", objs.len() + 1));
        for o in offsets {
            out.push_str(&format!("{:010} 00000 n \n", o));
        }
        let info = if title.is_some() { " /Info 4 0 R" } else { "" };
        out.push_str(&format!(
            "trailer\n<< /Size {} /Root 1 0 R{} >>\nstartxref\n{}\n%%EOF\n",
            objs.len() + 1,
            info,
            xref
        ));
        out.into_bytes()
    }

    struct Env {
        root: std::path::PathBuf,
        docs_dir: std::path::PathBuf,
        db: Database,
    }

    impl Env {
        async fn new() -> Self {
            let root = std::env::temp_dir().join(format!("neutrino-import-{}", Uuid::new_v4()));
            std::fs::create_dir_all(&root).unwrap();
            // a file DB: every pooled connection of an in-memory DB would be its own database
            let url = format!("sqlite://{}", root.join("test.db").display());
            let db = Database::new(&url).await.unwrap();
            Self { docs_dir: root.join("documents"), root, db }
        }

        fn source(&self, name: &str, bytes: &[u8]) -> std::path::PathBuf {
            let path = self.root.join(name);
            std::fs::write(&path, bytes).unwrap();
            path
        }

        fn stored_files(&self) -> usize {
            std::fs::read_dir(&self.docs_dir).map(|d| d.count()).unwrap_or(0)
        }
    }

    async fn import(env: &Env, source: &Path, session: Option<Uuid>) -> Result<ImportOutcome, String> {
        match import_pdf(&env.db, &env.docs_dir, source, session, None).await? {
            ImportResult::Imported(outcome) => Ok(*outcome),
            ImportResult::Trashed { .. } => Err("asked about the Trash".into()),
        }
    }

    /// A PDF imported once and then moved to the Trash.
    async fn trashed_paper(env: &Env) -> (PathBuf, Uuid) {
        let src = env.source("paper.pdf", &pdf_bytes(Some("Paper")));
        let id = import(env, &src, None).await.unwrap().document.id;
        env.db.documents().trash(id).await.unwrap();
        (src, id)
    }

    impl Drop for Env {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.root).ok();
        }
    }

    #[tokio::test]
    async fn new_file_is_copied_hashed_and_titled() {
        let env = Env::new().await;
        let src = env.source("paper.pdf", &pdf_bytes(Some("Attention Paper")));

        let out = import(&env, &src, None).await.unwrap();

        assert!(out.created);
        assert!(!out.added_to_session);
        assert_eq!(out.document.title, "Attention Paper");
        assert_eq!(env.stored_files(), 1);
        assert!(Path::new(&out.document.file_path).exists());
        assert!(env.db.documents().get_doc_hash(out.document.id).await.unwrap().is_some());
    }

    #[tokio::test]
    async fn title_falls_back_to_file_stem() {
        let env = Env::new().await;
        let src = env.source("my notes.pdf", &pdf_bytes(None));

        let out = import(&env, &src, None).await.unwrap();

        assert_eq!(out.document.title, "my notes");
    }

    #[tokio::test]
    async fn same_bytes_under_another_name_is_not_imported_twice() {
        let env = Env::new().await;
        let bytes = pdf_bytes(Some("Same"));
        let first = import(&env, &env.source("a.pdf", &bytes), None).await.unwrap();

        let second = import(&env, &env.source("b.pdf", &bytes), None).await.unwrap();

        assert!(!second.created);
        assert_eq!(second.document.id, first.document.id);
        assert_eq!(env.stored_files(), 1);
    }

    #[tokio::test]
    async fn session_link_is_reported_once() {
        let env = Env::new().await;
        let session = env.db.sessions().create("S".into(), None).await.unwrap();
        let src = env.source("a.pdf", &pdf_bytes(Some("T")));

        let first = import(&env, &src, Some(session.id)).await.unwrap();
        let second = import(&env, &src, Some(session.id)).await.unwrap();

        assert!(first.created && first.added_to_session);
        assert!(!second.created && !second.added_to_session);
        let docs = env.db.session_documents().find_documents_by_session(session.id).await.unwrap();
        assert_eq!(docs.len(), 1);
    }

    #[tokio::test]
    async fn existing_document_can_be_added_to_another_session() {
        let env = Env::new().await;
        let session = env.db.sessions().create("S".into(), None).await.unwrap();
        let src = env.source("a.pdf", &pdf_bytes(Some("T")));
        import(&env, &src, None).await.unwrap();

        let out = import(&env, &src, Some(session.id)).await.unwrap();

        assert!(!out.created);
        assert!(out.added_to_session);
    }

    #[tokio::test]
    async fn garbage_pdf_fails_and_leaves_no_file() {
        let env = Env::new().await;
        let src = env.source("bad.pdf", b"this is not a pdf");

        let res = import(&env, &src, None).await;

        assert!(res.is_err());
        assert_eq!(env.stored_files(), 0);
        assert!(env.db.documents().find_all().await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn backfill_hashes_legacy_documents() {
        let env = Env::new().await;
        let src = env.source("old.pdf", &pdf_bytes(Some("Old")));
        let legacy = env.db.documents()
            .create_with_metadata("Old".into(), src.to_string_lossy().to_string(), "pdf".into(), None)
            .await
            .unwrap();
        let missing = env.db.documents()
            .create_with_metadata("Gone".into(), "does-not-exist.pdf".into(), "pdf".into(), None)
            .await
            .unwrap();

        backfill_hashes(&env.db).await;

        assert!(env.db.documents().get_doc_hash(legacy.id).await.unwrap().is_some());
        assert!(env.db.documents().get_doc_hash(missing.id).await.unwrap().is_none());
    }

    #[tokio::test]
    async fn reimporting_restores_missing_file_on_disk() {
        let env = Env::new().await;
        let src = env.source("paper.pdf", &pdf_bytes(Some("Paper")));
        let first = import(&env, &src, None).await.unwrap();
        let stored_path = PathBuf::from(&first.document.file_path);
        assert!(stored_path.exists());

        // Simulate missing file on disk while DB row still exists
        std::fs::remove_file(&stored_path).unwrap();
        assert!(!stored_path.exists());

        let second = import(&env, &src, None).await.unwrap();
        assert_eq!(second.document.id, first.document.id);
        assert!(stored_path.exists());
    }

    #[tokio::test]
    async fn only_files_inside_the_documents_folder_are_removed() {
        let env = Env::new().await;
        let outside = env.source("mine.pdf", &pdf_bytes(Some("Mine")));
        let imported = import(&env, &outside, None).await.unwrap();
        let stored = imported.document.file_path.clone();

        remove_managed_files(&env.docs_dir, &[stored.clone(), outside.to_string_lossy().into_owned()]);

        assert!(!Path::new(&stored).exists());
        assert!(outside.exists());
    }

    #[tokio::test]
    async fn a_trashed_pdf_is_asked_about_and_nothing_changes() {
        let env = Env::new().await;
        let (src, _) = trashed_paper(&env).await;
        let session = env.db.sessions().create("S".into(), None).await.unwrap();

        let out = import_pdf(&env.db, &env.docs_dir, &src, Some(session.id), None).await.unwrap();

        assert!(matches!(out, ImportResult::Trashed { trashed_title } if trashed_title == "Paper"));
        assert!(env.db.documents().find_all().await.unwrap().is_empty());
        assert_eq!(env.db.trash_items().list().await.unwrap().len(), 1);
        assert_eq!(env.stored_files(), 1);
    }

    #[tokio::test]
    async fn a_trashed_pdf_can_be_restored_by_importing_it() {
        let env = Env::new().await;
        let (src, id) = trashed_paper(&env).await;

        let out = import_pdf(&env.db, &env.docs_dir, &src, None, Some(OnTrashed::Restore)).await.unwrap();

        assert!(matches!(out, ImportResult::Imported(o) if o.restored && !o.created && o.document.id == id));
        assert!(env.db.trash_items().list().await.unwrap().is_empty());
        assert_eq!(env.stored_files(), 1);
    }

    #[tokio::test]
    async fn a_trashed_pdf_can_be_imported_as_new() {
        let env = Env::new().await;
        let (src, id) = trashed_paper(&env).await;

        let out = import_pdf(&env.db, &env.docs_dir, &src, None, Some(OnTrashed::New)).await.unwrap();

        assert!(matches!(out, ImportResult::Imported(o) if o.created && !o.restored && o.document.id != id));
        assert_eq!(env.db.trash_items().list().await.unwrap().len(), 1);
        assert_eq!(env.stored_files(), 2);
        // the new copy is live now, so a late "restore" answer restores nothing and says so
        let late = import_pdf(&env.db, &env.docs_dir, &src, None, Some(OnTrashed::Restore)).await.unwrap();
        assert!(matches!(late, ImportResult::Imported(o) if !o.created && !o.restored));
    }

    #[tokio::test]
    async fn repairs_garbled_utf16_document_title() {
        let env = Env::new().await;
        let src = env.source("clean.pdf", &pdf_bytes(Some("Clean Title")));
        let doc = env
            .db
            .documents()
            .create_with_metadata(
                "\u{FFFD}\u{FFFD}\0C\0l\0e\0a\0n".into(),
                src.to_string_lossy().to_string(),
                "pdf".into(),
                None,
            )
            .await
            .unwrap();

        assert!(looks_like_garbled_utf16(&doc.title));
        repair_garbled_pdf_titles(&env.db).await;

        let repaired = env.db.documents().find_by_id(doc.id).await.unwrap().unwrap();
        assert_eq!(repaired.title, "Clean Title");
    }
}
