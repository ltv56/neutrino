use anyhow::Result;
use sqlx::{SqlitePool, sqlite::SqliteConnectOptions};
use std::path::Path;
use std::str::FromStr;
use std::sync::Arc;

pub mod errors;
pub mod models;
pub mod repositories;
pub mod transactions;
pub mod backup;
pub mod bundle;
pub mod trash;

#[cfg(test)]
mod folder_session_tests;
#[cfg(test)]
mod fts_tests;
#[cfg(test)]
mod note_link_tests;
#[cfg(test)]
mod note_title_migration_tests;
#[cfg(test)]
mod orphan_notes_tests;
#[cfg(test)]
mod trash_tests;

use repositories::{SessionRepository, DocumentRepository, NoteRepository, ReadingEventRepository, SessionDocumentRepository, NoteLinkRepository, FolderRepository, DocumentPageRepository, PaperReferenceRepository, TrashRepository};
use transactions::*;

#[derive(Clone)]
pub struct Database {
    pool: Arc<SqlitePool>,
    sessions: SessionRepository,
    documents: DocumentRepository,
    notes: NoteRepository,
    reading_events: ReadingEventRepository,
    trash_items: TrashRepository,
    session_documents: SessionDocumentRepository,
    note_links: NoteLinkRepository,
    folders: FolderRepository,
    document_pages: DocumentPageRepository,
    paper_references: PaperReferenceRepository,
    transactions: TransactionService,
}

impl Database {
    pub async fn new(database_url: &str) -> Result<Self> {
        use sqlx::sqlite::{SqliteJournalMode, SqliteSynchronous};
        use std::time::Duration;

        let options = SqliteConnectOptions::from_str(database_url)?
            .create_if_missing(true)
            // Enable WAL mode for better concurrency
            .journal_mode(SqliteJournalMode::Wal)
            // Set busy timeout to 30 seconds (prevent "database is locked" errors)
            .busy_timeout(Duration::from_secs(30))
            // Use NORMAL synchronous mode (balance between safety and performance)
            .synchronous(SqliteSynchronous::Normal)
            // Optimize for better performance
            .pragma("cache_size", "-64000") // 64MB cache
            .pragma("temp_store", "memory");
        let db_dir = options.get_filename().parent().map(Path::to_path_buf).unwrap_or_default();

        let pool = SqlitePool::connect_with(options).await?;

        log::info!("[Database] SQLite configured:");
        log::info!("  - Journal mode: WAL");
        log::info!("  - Busy timeout: 30s");
        log::info!("  - Synchronous: NORMAL");
        log::info!("  - Cache size: 64MB");

        // Get migrations before running. A read error must not look like a new database,
        // which would skip the backup.
        let has_history: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE name = '_sqlx_migrations')",
        )
        .fetch_one(&pool)
        .await?;
        let migrations_before: Vec<i64> = if has_history {
            sqlx::query_scalar("SELECT version FROM _sqlx_migrations ORDER BY version")
                .fetch_all(&pool)
                .await?
        } else {
            Vec::new()
        };

        let migrator = sqlx::migrate!("./migrations");
        let has_pending = migrator.iter().any(|m| !migrations_before.contains(&m.version));
        let today = chrono::Local::now().date_naive();
        let applied = migrations_before.last().copied();
        backup::backup_if_due(&pool, &db_dir, today, applied, has_pending).await?;

        // Run migrations
        migrator.run(&pool).await?;

        // Get migrations after running
        let migrations_after: Vec<i64> =
            sqlx::query_scalar("SELECT version FROM _sqlx_migrations ORDER BY version")
                .fetch_all(&pool)
                .await
                .unwrap_or_default();

        // Log only NEW migrations
        let new_migrations: Vec<i64> = migrations_after
            .iter()
            .filter(|v| !migrations_before.contains(v))
            .copied()
            .collect();

        if !new_migrations.is_empty() {
            log::info!("[Migrations] ✨ Applied new migrations: {:?}", new_migrations);
        } else {
            log::info!("[Migrations] ✓ All migrations up to date");
        }

        let pool = Arc::new(pool);
        let sessions = SessionRepository::new(pool.clone());

        // Notes left without a session (older data, deleted sessions) are invisible in the UI.
        match sessions.adopt_orphan_notes().await {
            Ok(0) => {}
            Ok(moved) => log::info!("[Startup] Moved {} notes without a session into Quick Notes", moved),
            Err(e) => log::warn!("[Startup] Could not move notes without a session: {}", e),
        }

        Ok(Self {
            sessions,
            documents: DocumentRepository::new(pool.clone()),
            notes: NoteRepository::new(pool.clone()),
            reading_events: ReadingEventRepository::new(pool.clone()),
            trash_items: TrashRepository::new(pool.clone()),
            session_documents: SessionDocumentRepository::new(pool.clone()),
            note_links: NoteLinkRepository::new(pool.clone()),
            folders: FolderRepository::new(pool.clone()),
            document_pages: DocumentPageRepository::new(pool.clone()),
            paper_references: PaperReferenceRepository::new(pool.clone()),
            transactions: TransactionService::new(pool.clone()),
            pool,
        })
    }

    pub fn sessions(&self) -> &SessionRepository {
        &self.sessions
    }

    pub fn documents(&self) -> &DocumentRepository {
        &self.documents
    }

    pub fn notes(&self) -> &NoteRepository {
        &self.notes
    }

    pub fn trash_items(&self) -> &TrashRepository {
        &self.trash_items
    }

    pub fn reading_events(&self) -> &ReadingEventRepository {
        &self.reading_events
    }

    pub fn session_documents(&self) -> &SessionDocumentRepository {
        &self.session_documents
    }

    pub fn note_links(&self) -> &NoteLinkRepository {
        &self.note_links
    }

    pub fn folders(&self) -> &FolderRepository {
        &self.folders
    }

    pub fn document_pages(&self) -> &DocumentPageRepository {
        &self.document_pages
    }

    pub fn paper_references(&self) -> &PaperReferenceRepository {
        &self.paper_references
    }

    pub fn transactions(&self) -> &TransactionService {
        &self.transactions
    }

    // Keep for backward compatibility
    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }
}
