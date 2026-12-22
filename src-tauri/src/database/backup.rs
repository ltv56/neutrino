use anyhow::{Context, Result};
use chrono::NaiveDate;
use sqlx::SqlitePool;
use std::path::Path;

const KEEP_DAILY: usize = 7;
const KEEP_PRE_MIGRATION: usize = 3;

/// Copies the database before anything changes it. `applied` is the newest migration already in
/// the database, `None` for a new one.
pub async fn backup_if_due(
    pool: &SqlitePool,
    db_dir: &Path,
    today: NaiveDate,
    applied: Option<i64>,
    has_pending_migration: bool,
) -> Result<()> {
    let Some(applied) = applied else {
        return Ok(());
    };
    let dir = db_dir.join("backups");

    remove_half_copies(&dir);

    // A missed daily copy must not stop the app.
    let daily = dir.join(format!("daily-{today}.db"));
    if let Err(e) = copy_once(pool, &daily).await {
        log::warn!("[Backup] Daily backup failed: {e:#}");
    }
    prune(&dir, KEEP_DAILY, |name| {
        let date = name.strip_prefix("daily-")?.strip_suffix(".db")?;
        date.parse::<NaiveDate>().ok()
    });

    if has_pending_migration {
        // An earlier copy of this version may predate work done after a restore.
        let mut target = dir.join(format!("premigrate-{applied}.db"));
        if target.exists() {
            target = dir.join(format!("premigrate-{applied}-{today}.db"));
        }
        copy_once(pool, &target).await.context("Backup before migration failed")?;
        prune(&dir, KEEP_PRE_MIGRATION, |name| {
            let stem = name.strip_prefix("premigrate-")?.strip_suffix(".db")?;
            let (version, date) = match stem.split_once('-') {
                Some((version, date)) => (version, Some(date.parse::<NaiveDate>().ok()?)),
                None => (stem, None),
            };
            // After a restore, the copy just made can have the lowest version.
            let just_made = target.file_name()?.to_str()? == name;
            Some((just_made, version.parse::<i64>().ok()?, date))
        });
    }
    Ok(())
}

// An existing copy is kept: after a failed migration it is the only clean one.
async fn copy_once(pool: &SqlitePool, target: &Path) -> Result<()> {
    if target.exists() {
        return Ok(());
    }
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir)?;
    }
    // Renamed only when complete, so a half copy never counts as a backup.
    let partial = target.with_extension("tmp");
    let partial_str = partial.to_str().context("Backup path is not valid UTF-8")?;
    sqlx::query("VACUUM INTO ?").bind(partial_str).execute(pool).await?;
    std::fs::rename(&partial, target)?;
    log::info!("[Backup] Wrote {}", target.display());
    Ok(())
}

// A run killed mid-copy leaves one, nearly as large as the database.
fn remove_half_copies(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let ours = name.starts_with("daily-") || name.starts_with("premigrate-");
        if ours
            && name.ends_with(".tmp")
            && let Err(e) = std::fs::remove_file(entry.path())
        {
            log::warn!("[Backup] Could not remove {name}: {e}");
        }
    }
}

// Only names that `key` accepts are ours to delete.
fn prune<K: Ord>(dir: &Path, keep: usize, key: impl Fn(&str) -> Option<K>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut copies: Vec<_> = entries
        .filter_map(|entry| {
            let entry = entry.ok()?;
            Some((key(entry.file_name().to_str()?)?, entry.path()))
        })
        .collect();
    copies.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, path) in copies.into_iter().skip(keep) {
        if let Err(e) = std::fs::remove_file(&path) {
            log::warn!("[Backup] Could not remove {}: {e}", path.display());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
    use std::path::PathBuf;

    struct Scratch(PathBuf);

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    async fn open(path: &Path) -> SqlitePool {
        let options = SqliteConnectOptions::new().filename(path).create_if_missing(true);
        SqlitePoolOptions::new().max_connections(1).connect_with(options).await.unwrap()
    }

    async fn setup() -> (Scratch, SqlitePool) {
        let dir = std::env::temp_dir().join(format!("neutrino-backup-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let pool = open(&dir.join("neutrino.db")).await;
        sqlx::query("CREATE TABLE t (v TEXT)").execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO t VALUES ('first')").execute(&pool).await.unwrap();
        (Scratch(dir), pool)
    }

    fn day(d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, d).unwrap()
    }

    async fn rows(path: &Path) -> i64 {
        let pool = open(path).await;
        let count = sqlx::query_scalar("SELECT COUNT(*) FROM t").fetch_one(&pool).await.unwrap();
        pool.close().await;
        count
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir.join("backups"))
            .map(|entries| entries.map(|e| e.unwrap().file_name().into_string().unwrap()).collect())
            .unwrap_or_default();
        names.sort();
        names
    }

    #[tokio::test]
    async fn daily_copy_has_the_rows_and_is_made_once_a_day() {
        let (dir, pool) = setup().await;
        backup_if_due(&pool, &dir.0, day(1), Some(21), false).await.unwrap();
        sqlx::query("INSERT INTO t VALUES ('second')").execute(&pool).await.unwrap();
        backup_if_due(&pool, &dir.0, day(1), Some(21), false).await.unwrap();

        assert_eq!(names(&dir.0), ["daily-2026-12-01.db"]);
        assert_eq!(rows(&dir.0.join("backups/daily-2026-12-01.db")).await, 1);
    }

    #[tokio::test]
    async fn a_later_pre_migration_copy_does_not_replace_the_first() {
        let (dir, pool) = setup().await;
        backup_if_due(&pool, &dir.0, day(1), Some(21), true).await.unwrap();
        sqlx::query("INSERT INTO t VALUES ('added after a restore')").execute(&pool).await.unwrap();
        backup_if_due(&pool, &dir.0, day(2), Some(21), true).await.unwrap();
        backup_if_due(&pool, &dir.0, day(2), Some(21), true).await.unwrap();

        let copies: Vec<String> = names(&dir.0).into_iter().filter(|n| n.starts_with("pre")).collect();
        assert_eq!(copies, ["premigrate-21-2026-12-02.db", "premigrate-21.db"]);
        assert_eq!(rows(&dir.0.join("backups/premigrate-21.db")).await, 1);
        assert_eq!(rows(&dir.0.join("backups/premigrate-21-2026-12-02.db")).await, 2);
    }

    // After a restore the schema can be older than the copies already there.
    #[tokio::test]
    async fn the_copy_just_made_is_not_pruned() {
        let (dir, pool) = setup().await;
        let backups = dir.0.join("backups");
        std::fs::create_dir_all(&backups).unwrap();
        for v in [23, 24, 25] {
            std::fs::write(backups.join(format!("premigrate-{v}.db")), "old").unwrap();
        }

        backup_if_due(&pool, &dir.0, day(1), Some(21), true).await.unwrap();

        let copies: Vec<String> = names(&dir.0).into_iter().filter(|n| n.starts_with("pre")).collect();
        assert_eq!(copies, ["premigrate-21.db", "premigrate-24.db", "premigrate-25.db"]);
    }

    #[tokio::test]
    async fn keeps_the_newest_copies_and_leaves_other_files() {
        let (dir, pool) = setup().await;
        let backups = dir.0.join("backups");
        std::fs::create_dir_all(&backups).unwrap();
        for d in 1..=8 {
            std::fs::write(backups.join(format!("daily-2026-12-0{d}.db")), "old").unwrap();
        }
        for v in [9, 10, 99] {
            std::fs::write(backups.join(format!("premigrate-{v}.db")), "old").unwrap();
        }
        std::fs::write(backups.join("daily-mine.db"), "kept").unwrap();

        backup_if_due(&pool, &dir.0, day(9), Some(100), true).await.unwrap();

        let mut expected: Vec<String> = (3..=9).map(|d| format!("daily-2026-12-0{d}.db")).collect();
        expected.push("daily-mine.db".into());
        expected.extend([10, 100, 99].map(|v| format!("premigrate-{v}.db")));
        assert_eq!(names(&dir.0), expected);
    }

    #[tokio::test]
    async fn removes_half_copies_left_by_a_killed_run() {
        let (dir, pool) = setup().await;
        let backups = dir.0.join("backups");
        std::fs::create_dir_all(&backups).unwrap();
        for name in ["daily-2026-12-01.tmp", "premigrate-20.tmp", "mine.tmp"] {
            std::fs::write(backups.join(name), "half").unwrap();
        }

        backup_if_due(&pool, &dir.0, day(2), Some(21), false).await.unwrap();

        assert_eq!(names(&dir.0), ["daily-2026-12-02.db", "mine.tmp"]);
    }

    #[tokio::test]
    async fn new_database_is_not_backed_up() {
        let (dir, pool) = setup().await;
        backup_if_due(&pool, &dir.0, day(1), None, true).await.unwrap();
        assert!(names(&dir.0).is_empty());
    }

    #[tokio::test]
    async fn only_a_failed_pre_migration_copy_is_an_error() {
        let (dir, pool) = setup().await;
        std::fs::write(dir.0.join("backups"), "a file, not a folder").unwrap();

        assert!(backup_if_due(&pool, &dir.0, day(1), Some(21), false).await.is_ok());
        assert!(backup_if_due(&pool, &dir.0, day(1), Some(21), true).await.is_err());
    }

    #[tokio::test]
    async fn startup_backs_up_before_a_pending_migration() {
        let (dir, pool) = setup().await;
        pool.close().await;
        let path = dir.0.join("app.db");
        let url = format!("sqlite://{}", path.display());
        crate::database::Database::new(&url).await.unwrap().pool().close().await;
        assert!(names(&dir.0).is_empty(), "a new database has nothing to back up");

        // Undo the last migration so the next start has one pending.
        let pool = open(&path).await;
        for sql in [
            "ALTER TABLE reading_events DROP COLUMN anchor_json",
            "ALTER TABLE reading_events DROP COLUMN doc_hash",
            "DELETE FROM _sqlx_migrations WHERE version = 21",
        ] {
            sqlx::query(sql).execute(&pool).await.unwrap();
        }
        let applied: i64 = sqlx::query_scalar("SELECT MAX(version) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        pool.close().await;
        crate::database::Database::new(&url).await.unwrap().pool().close().await;

        let today = chrono::Local::now().date_naive();
        assert_eq!(names(&dir.0), [format!("daily-{today}.db"), format!("premigrate-{applied}.db")]);
    }
}
