//! Brings an export folder back in: the data file through `database::bundle`, the PDFs by their content.

use super::import::hash_file;
use super::storage::unique_pdf_path;
use crate::database::Database;
use crate::database::bundle::{Bundle, FILE_NAME, MergeReport, OnDifferent, merge, papers_not_here, parse_bundle};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const MAX_DATA_BYTES: u64 = 512 * 1024 * 1024;

pub struct Export {
    pub bundle: Bundle,
    /// By content hash, so a PDF can be renamed, or added to the folder later
    pdfs: HashMap<String, PathBuf>,
}

pub async fn open_export(folder: &Path) -> Result<Export, String> {
    let file = folder.join(FILE_NAME);
    let size = match tokio::fs::metadata(&file).await {
        Ok(m) if m.is_file() => m.len(),
        _ => return Err(format!("There is no {FILE_NAME} in this folder. Choose a folder that Neutrino exported.")),
    };
    if size > MAX_DATA_BYTES {
        return Err(format!("{FILE_NAME} is too large to read."));
    }
    let bytes = tokio::fs::read(&file).await.map_err(|e| format!("Could not read {FILE_NAME}: {e}"))?;
    let bundle = parse_bundle(&bytes)?;

    let mut pdfs = HashMap::new();
    if let Ok(mut entries) = tokio::fs::read_dir(folder.join("PDFs")).await {
        while let Ok(Some(entry)) = entries.next_entry().await {
            let path = entry.path();
            let is_pdf = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"));
            // one unreadable PDF leaves its paper out, not the whole import
            if is_pdf && let Ok(hash) = hash_file(&path).await {
                pdfs.insert(hash, path);
            }
        }
    }
    Ok(Export { bundle, pdfs })
}

// BEGIN IMMEDIATE below: a merge reads first, and a save in between would make its first write fail.

/// What an import would do, without doing it.
pub async fn preview_import(db: &Database, export: &Export) -> Result<MergeReport, String> {
    let mut tx = db.pool().begin_with("BEGIN IMMEDIATE").await.map_err(|e| e.to_string())?;
    let report = merge(&mut tx, &export.bundle, &export.pdfs, OnDifferent::Keep).await.map_err(|e| e.to_string())?;
    tx.rollback().await.map_err(|e| e.to_string())?;
    Ok(report)
}

/// All or nothing: a failure takes back the rows and the PDFs copied for them.
pub async fn run_import(db: &Database, docs_dir: &Path, export: &Export, on: OnDifferent) -> Result<MergeReport, String> {
    let mut copied = HashMap::new();
    let result = copy_and_merge(db, docs_dir, export, on, &mut copied).await;
    if result.is_err() {
        for path in copied.values() {
            let _ = std::fs::remove_file(path);
        }
    }
    result
}

async fn copy_and_merge(
    db: &Database,
    docs_dir: &Path,
    export: &Export,
    on: OnDifferent,
    copied: &mut HashMap<String, PathBuf>,
) -> Result<MergeReport, String> {
    let needed = {
        let mut conn = db.pool().acquire().await.map_err(|e| e.to_string())?;
        papers_not_here(&mut conn, &export.bundle).await.map_err(|e| e.to_string())?
    };
    tokio::fs::create_dir_all(docs_dir).await.map_err(|e| format!("Could not create the documents folder: {e}"))?;
    for hash in needed {
        let Some(source) = export.pdfs.get(&hash) else { continue };
        let name = source.file_name().and_then(|n| n.to_str()).unwrap_or("paper.pdf");
        let stored = unique_pdf_path(docs_dir, name);
        copied.insert(hash, stored.clone());
        tokio::fs::copy(source, &stored).await.map_err(|e| format!("Could not copy {name}: {e}"))?;
    }
    let mut tx = db.pool().begin_with("BEGIN IMMEDIATE").await.map_err(|e| e.to_string())?;
    let report = merge(&mut tx, &export.bundle, copied, on).await.map_err(|e| e.to_string())?;
    tx.commit().await.map_err(|e| e.to_string())?;
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::bundle::{Parts, read_bundle};
    use crate::documents::export_bundle::{ExportPdf, write_bundle};

    const AT: &str = "2026-12-01T10:00:00+00:00";

    struct App {
        root: PathBuf,
        db: Database,
    }
    impl App {
        async fn new() -> Self {
            let root = std::env::temp_dir().join(format!("neutrino-restore-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(root.join("documents")).unwrap();
            let db = Database::new(&format!("sqlite://{}", root.join("test.db").display())).await.unwrap();
            Self { root, db }
        }
        fn docs(&self) -> PathBuf {
            self.root.join("documents")
        }
        fn stored(&self) -> usize {
            std::fs::read_dir(self.docs()).unwrap().count()
        }
        async fn count(&self, table: &str) -> i64 {
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}"))).fetch_one(self.db.pool()).await.unwrap()
        }
    }
    impl Drop for App {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    /// An app with one paper and one highlight, exported with its PDF.
    async fn exported(app: &App) -> PathBuf {
        let source = app.docs().join("stored.pdf");
        std::fs::write(&source, "%PDF one").unwrap();
        let hash = hash_file(&source).await.unwrap();
        let (paper, mark) = (uuid::Uuid::new_v4(), uuid::Uuid::new_v4());
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "INSERT INTO documents (id, title, file_path, content_type, created_at, updated_at, doc_hash)
                 VALUES ('{paper}', 'One', 'x', 'pdf', '{AT}', '{AT}', '{hash}');
             INSERT INTO reading_events (id, document_id, event_type, page_number, created_at, updated_at)
                 VALUES ('{mark}', '{paper}', 'highlight', 1, '{AT}', '{AT}');"
        )))
        .execute(app.db.pool())
        .await
        .unwrap();
        let data = read_bundle(app.db.pool(), None, Parts { notes: true, highlights: true, papers: true }).await.unwrap();
        write_bundle(&app.root, "Export", &[], &[ExportPdf { title: "One".into(), source }], &data).unwrap().path
    }

    #[tokio::test]
    async fn a_folder_written_by_one_app_is_read_by_another() {
        let (from, to) = (App::new().await, App::new().await);
        let folder = exported(&from).await;
        std::fs::rename(folder.join("PDFs/One.pdf"), folder.join("PDFs/renamed by hand.PDF")).unwrap();

        let export = open_export(&folder).await.unwrap();
        let plan = preview_import(&to.db, &export).await.unwrap();
        assert_eq!((plan.new_papers, plan.new_highlights), (1, 1));
        assert_eq!((to.count("documents").await, to.stored()), (0, 0));

        assert_eq!(run_import(&to.db, &to.docs(), &export, OnDifferent::Keep).await.unwrap(), plan);
        let path: String = sqlx::query_scalar("SELECT file_path FROM documents").fetch_one(to.db.pool()).await.unwrap();
        assert_eq!(std::fs::read_to_string(path).unwrap(), "%PDF one");

        run_import(&to.db, &to.docs(), &export, OnDifferent::Keep).await.unwrap();
        assert_eq!((to.count("documents").await, to.stored()), (1, 1));
    }

    #[tokio::test]
    async fn another_file_under_the_same_name_is_not_taken() {
        let (from, to) = (App::new().await, App::new().await);
        let folder = exported(&from).await;
        std::fs::write(folder.join("PDFs/One.pdf"), "%PDF other").unwrap();
        let report = run_import(&to.db, &to.docs(), &open_export(&folder).await.unwrap(), OnDifferent::Keep).await.unwrap();
        assert_eq!(report.missing_papers, ["One"]);
        assert_eq!(to.stored(), 0);
    }

    #[tokio::test]
    async fn a_failure_takes_everything_back() {
        let (from, to) = (App::new().await, App::new().await);
        let export = open_export(&exported(&from).await).await.unwrap();
        // fails after the paper was written
        sqlx::raw_sql("CREATE TRIGGER stop BEFORE INSERT ON reading_events BEGIN SELECT RAISE(ABORT, 'stop'); END").execute(to.db.pool()).await.unwrap();
        assert!(run_import(&to.db, &to.docs(), &export, OnDifferent::Keep).await.is_err());
        assert_eq!((to.count("documents").await, to.stored()), (0, 0));
    }

    #[tokio::test]
    async fn another_folder_is_refused_with_a_reason() {
        let app = App::new().await;
        assert!(open_export(&app.root).await.err().unwrap().contains("no neutrino.json"));
    }
}
