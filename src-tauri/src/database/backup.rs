use anyhow::{Context, Result};
use chrono::{NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const KEEP_DAILY: usize = 7;
const KEEP_PRE_MIGRATION: usize = 3;
const KEEP_MANUAL: usize = 3;
const KEEP_PRE_IMPORT: usize = 3;
const MANUAL: &str = "manual-";
const PRE_IMPORT: &str = "preimport-";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct BackupConfig {
    /// The daily copy. The one before a migration is always made.
    pub enabled: bool,
    pub folder: Option<PathBuf>,
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self { enabled: true, folder: None }
    }
}

#[derive(Debug, Serialize)]
pub struct BackupStatus {
    pub enabled: bool,
    pub folder: String,
    pub is_default: bool,
    pub unavailable: bool,
    pub latest_ms: Option<u128>,
}

pub fn load_config(db_dir: &Path) -> BackupConfig {
    std::fs::read_to_string(db_dir.join("backup.json"))
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn save_config(db_dir: &Path, config: &BackupConfig) -> Result<()> {
    let raw = serde_json::to_string_pretty(config)?;
    // A half-written file would read as the defaults and forget the chosen folder.
    let partial = db_dir.join("backup.json.tmp");
    std::fs::write(&partial, raw)
        .and_then(|()| std::fs::rename(&partial, db_dir.join("backup.json")))
        .context("Could not save backup settings")
}

pub fn status(db_dir: &Path) -> BackupStatus {
    let config = load_config(db_dir);
    let unavailable = config.folder.as_deref().is_some_and(|dir| !is_writable(dir));
    let default = db_dir.join("backups");
    let folder = config.folder.clone().unwrap_or_else(|| default.clone());
    // While the chosen folder is away, the copies are in the default one.
    let latest_ms = latest_copy(if unavailable { &default } else { &folder });
    BackupStatus {
        enabled: config.enabled,
        folder: folder.display().to_string(),
        is_default: config.folder.is_none(),
        unavailable,
        latest_ms,
    }
}

// Two copies at the same time would share a half file.
static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// A copy the user asked for. Returns where it went: the default folder if the chosen one failed.
pub async fn manual_copy(pool: &SqlitePool, db_dir: &Path, now: NaiveDateTime) -> Result<PathBuf> {
    stamped_copy(pool, db_dir, now, MANUAL, KEEP_MANUAL).await
}

/// Kept apart from the manual ones, so an import never pushes out a copy the user made.
pub async fn copy_before_import(pool: &SqlitePool, db_dir: &Path, now: NaiveDateTime) -> Result<PathBuf> {
    stamped_copy(pool, db_dir, now, PRE_IMPORT, KEEP_PRE_IMPORT).await
}

async fn stamped_copy(pool: &SqlitePool, db_dir: &Path, now: NaiveDateTime, prefix: &str, keep: usize) -> Result<PathBuf> {
    let _guard = LOCK.lock().await;
    let name = format!("{prefix}{}.db", now.format(STAMP));
    let config = load_config(db_dir);
    let name_ref = &name;
    let dir = first_that_works(target_dirs(db_dir, &config), |dir| async move {
        copy_once(pool, &dir.join(name_ref)).await?;
        prune(&dir, keep, |name| stamp_of(name, prefix));
        Ok(())
    })
    .await?;
    Ok(dir.join(name))
}

/// The folder to show: the chosen one, or the default while that is away.
pub fn current_folder(db_dir: &Path) -> Result<PathBuf> {
    let dir = target_dirs(db_dir, &load_config(db_dir)).swap_remove(0);
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// Saves the settings and, with the daily copy on, makes today's at once.
pub async fn update(
    pool: &SqlitePool,
    db_dir: &Path,
    config: BackupConfig,
    today: NaiveDate,
) -> Result<BackupStatus> {
    let _guard = LOCK.lock().await;

    // Only a new folder is checked: a saved one may be away while the switch is flipped.
    if config.folder != load_config(db_dir).folder
        && let Some(dir) = &config.folder
        && !is_writable(dir)
    {
        anyhow::bail!("Neutrino cannot write to {}", dir.display());
    }
    save_config(db_dir, &config)?;
    let mut fell_back = false;
    if config.enabled {
        let used = daily_copy(pool, db_dir, &config, today).await?;
        fell_back = config.folder.as_ref().is_some_and(|chosen| *chosen != used);
    }
    let mut saved = status(db_dir);
    saved.unavailable |= fell_back;
    Ok(saved)
}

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
    let config = load_config(db_dir);
    for dir in target_dirs(db_dir, &config) {
        remove_half_copies(&dir);
    }

    // A missed daily copy must not stop the app.
    if config.enabled
        && let Err(e) = daily_copy(pool, db_dir, &config, today).await
    {
        log::warn!("[Backup] Daily backup failed: {e:#}");
    }

    if has_pending_migration {
        first_that_works(target_dirs(db_dir, &config), |dir| async move {
            pre_migration_copy(pool, &dir, today, applied).await
        })
        .await
        .context("Backup before migration failed")?;
    }
    Ok(())
}

// The chosen folder first, then the default. A chosen folder is never created: a missing one
// means an unplugged drive or an unmounted share.
fn target_dirs(db_dir: &Path, config: &BackupConfig) -> Vec<PathBuf> {
    let chosen = config.folder.clone().filter(|dir| dir.is_dir());
    chosen.into_iter().chain([db_dir.join("backups")]).collect()
}

// Returns the folder that took the copy.
async fn first_that_works<F>(dirs: Vec<PathBuf>, copy: impl Fn(PathBuf) -> F) -> Result<PathBuf>
where
    F: Future<Output = Result<()>>,
{
    let mut last = None;
    for dir in dirs {
        match copy(dir.clone()).await {
            Ok(()) => return Ok(dir),
            Err(e) => {
                log::warn!("[Backup] Copy to {} failed: {e:#}", dir.display());
                last = Some(e);
            }
        }
    }
    Err(last.context("No backup folder")?)
}

async fn daily_copy(
    pool: &SqlitePool,
    db_dir: &Path,
    config: &BackupConfig,
    today: NaiveDate,
) -> Result<PathBuf> {
    first_that_works(target_dirs(db_dir, config), |dir| async move {
        copy_once(pool, &dir.join(format!("daily-{today}.db"))).await?;
        prune(&dir, KEEP_DAILY, daily_date);
        Ok(())
    })
    .await
}

async fn pre_migration_copy(
    pool: &SqlitePool,
    dir: &Path,
    today: NaiveDate,
    applied: i64,
) -> Result<()> {
    // An earlier copy of this version may predate work done after a restore.
    let mut target = dir.join(format!("premigrate-{applied}.db"));
    if target.exists() {
        target = dir.join(format!("premigrate-{applied}-{today}.db"));
    }
    copy_once(pool, &target).await?;
    prune(dir, KEEP_PRE_MIGRATION, |name| {
        let (version, date) = pre_migration_key(name)?;
        // After a restore, the copy just made can have the lowest version.
        let just_made = target.file_name()?.to_str()? == name;
        Some((just_made, version, date))
    });
    Ok(())
}

fn is_writable(dir: &Path) -> bool {
    let probe = dir.join(".neutrino-write-test");
    let written = std::fs::write(&probe, b"").is_ok();
    if written {
        let _ = std::fs::remove_file(&probe);
    }
    written
}

fn latest_copy(dir: &Path) -> Option<u128> {
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|entry| entry.file_name().to_str().is_some_and(is_ours))
        .filter_map(|entry| entry.metadata().ok()?.modified().ok())
        .filter_map(|time| Some(time.duration_since(UNIX_EPOCH).ok()?.as_millis()))
        .max()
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
    // VACUUM refuses a half copy left by an earlier failure.
    let _ = std::fs::remove_file(&partial);
    let copied = match sqlx::query("VACUUM INTO ?").bind(partial_str).execute(pool).await {
        Ok(_) => std::fs::rename(&partial, target).map_err(anyhow::Error::from),
        Err(e) => Err(e.into()),
    };
    if copied.is_err() {
        let _ = std::fs::remove_file(&partial);
    }
    copied?;
    log::info!("[Backup] Wrote {}", target.display());
    Ok(())
}

const STAMP: &str = "%Y-%m-%d-%H%M%S";

// Only names these accept are ours to delete or count.
fn daily_date(name: &str) -> Option<NaiveDate> {
    name.strip_prefix("daily-")?.strip_suffix(".db")?.parse().ok()
}

fn stamp_of(name: &str, prefix: &str) -> Option<NaiveDateTime> {
    let stamp = name.strip_prefix(prefix)?.strip_suffix(".db")?;
    NaiveDateTime::parse_from_str(stamp, STAMP).ok()
}

fn pre_migration_key(name: &str) -> Option<(i64, Option<NaiveDate>)> {
    let stem = name.strip_prefix("premigrate-")?.strip_suffix(".db")?;
    let (version, date) = match stem.split_once('-') {
        Some((version, date)) => (version, Some(date.parse().ok()?)),
        None => (stem, None),
    };
    Some((version.parse().ok()?, date))
}

fn is_ours(name: &str) -> bool {
    daily_date(name).is_some()
        || [MANUAL, PRE_IMPORT].iter().any(|prefix| stamp_of(name, prefix).is_some())
        || pre_migration_key(name).is_some()
}

// A run killed mid-copy leaves one, nearly as large as the database.
fn remove_half_copies(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if let Some(stem) = name.strip_suffix(".tmp")
            && is_ours(&format!("{stem}.db"))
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

    fn config(enabled: bool, folder: Option<PathBuf>) -> BackupConfig {
        BackupConfig { enabled, folder }
    }

    fn files(dir: &Path) -> Vec<String> {
        let mut files: Vec<String> = std::fs::read_dir(dir)
            .map(|entries| entries.map(|e| e.unwrap().file_name().into_string().unwrap()).collect())
            .unwrap_or_default();
        files.sort();
        files
    }

    #[tokio::test]
    async fn turning_daily_off_keeps_the_pre_migration_copy() {
        let (dir, pool) = setup().await;
        save_config(&dir.0, &config(false, None)).unwrap();
        backup_if_due(&pool, &dir.0, day(1), Some(21), true).await.unwrap();
        assert_eq!(names(&dir.0), ["premigrate-21.db"]);
    }

    #[tokio::test]
    async fn a_chosen_folder_gets_the_copies_and_keeps_other_files() {
        let (dir, pool) = setup().await;
        let chosen = dir.0.join("sync");
        std::fs::create_dir_all(&chosen).unwrap();
        std::fs::write(chosen.join("thesis.db"), "mine").unwrap();
        save_config(&dir.0, &config(true, Some(chosen.clone()))).unwrap();

        backup_if_due(&pool, &dir.0, day(1), Some(21), true).await.unwrap();

        assert_eq!(files(&chosen), ["daily-2026-12-01.db", "premigrate-21.db", "thesis.db"]);
        assert!(names(&dir.0).is_empty());
    }

    #[tokio::test]
    async fn a_missing_folder_falls_back_and_is_not_created() {
        let (dir, pool) = setup().await;
        let chosen = dir.0.join("unplugged");
        save_config(&dir.0, &config(true, Some(chosen.clone()))).unwrap();

        backup_if_due(&pool, &dir.0, day(1), Some(21), true).await.unwrap();

        assert_eq!(names(&dir.0), ["daily-2026-12-01.db", "premigrate-21.db"]);
        assert!(!chosen.exists());
    }

    #[tokio::test]
    async fn a_failed_write_to_the_chosen_folder_falls_back() {
        let (dir, pool) = setup().await;
        let chosen = dir.0.join("sync");
        // A folder where the half copy goes makes the write fail.
        std::fs::create_dir_all(chosen.join("daily-2026-12-01.tmp")).unwrap();
        std::fs::create_dir_all(chosen.join("premigrate-21.tmp")).unwrap();
        save_config(&dir.0, &config(true, Some(chosen))).unwrap();

        backup_if_due(&pool, &dir.0, day(1), Some(21), true).await.unwrap();

        assert_eq!(names(&dir.0), ["daily-2026-12-01.db", "premigrate-21.db"]);
    }

    #[test]
    fn an_unreadable_config_means_the_defaults() {
        let dir = Scratch(std::env::temp_dir().join(format!("neutrino-backup-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&dir.0).unwrap();
        assert_eq!(load_config(&dir.0), config(true, None));
        std::fs::write(dir.0.join("backup.json"), "{half").unwrap();
        assert_eq!(load_config(&dir.0), config(true, None));
    }

    #[tokio::test]
    async fn saving_settings_backs_up_at_once_and_reports_the_copy() {
        let (dir, pool) = setup().await;
        let chosen = dir.0.join("sync");
        std::fs::create_dir_all(&chosen).unwrap();

        let status = update(&pool, &dir.0, config(true, Some(chosen.clone())), day(1)).await.unwrap();

        assert_eq!(files(&chosen), ["daily-2026-12-01.db"]);
        assert_eq!(status.folder, chosen.display().to_string());
        assert!(!status.is_default && !status.unavailable);
        assert!(status.latest_ms.is_some());
    }

    #[tokio::test]
    async fn an_unusable_folder_is_rejected_and_not_saved() {
        let (dir, pool) = setup().await;
        let missing = dir.0.join("missing");

        assert!(update(&pool, &dir.0, config(true, Some(missing)), day(1)).await.is_err());
        assert_eq!(load_config(&dir.0), config(true, None));
    }

    // The saved folder can vanish later; the switch must still work then.
    #[tokio::test]
    async fn daily_can_be_turned_off_while_the_folder_is_missing() {
        let (dir, pool) = setup().await;
        let chosen = dir.0.join("unplugged");
        save_config(&dir.0, &config(true, Some(chosen.clone()))).unwrap();

        let status = update(&pool, &dir.0, config(false, Some(chosen)), day(1)).await.unwrap();

        assert!(status.unavailable && !status.enabled);
        assert!(names(&dir.0).is_empty());
    }

    #[tokio::test]
    async fn manual_copies_are_separate_from_the_daily_one_and_keep_three() {
        let (dir, pool) = setup().await;
        backup_if_due(&pool, &dir.0, day(1), Some(21), false).await.unwrap();
        sqlx::query("INSERT INTO t VALUES ('second')").execute(&pool).await.unwrap();

        let mut last = PathBuf::new();
        for second in 1..=4 {
            let now = day(1).and_hms_opt(9, 0, second).unwrap();
            last = manual_copy(&pool, &dir.0, now).await.unwrap();
        }

        assert_eq!(
            names(&dir.0),
            [
                "daily-2026-12-01.db",
                "manual-2026-12-01-090002.db",
                "manual-2026-12-01-090003.db",
                "manual-2026-12-01-090004.db",
            ]
        );
        assert_eq!(rows(&last).await, 2);
    }

    #[tokio::test]
    async fn copies_before_an_import_keep_three_and_never_push_out_a_manual_one() {
        let (dir, pool) = setup().await;
        let at = |second| day(1).and_hms_opt(9, 0, second).unwrap();
        manual_copy(&pool, &dir.0, at(0)).await.unwrap();
        for second in 1..=4 {
            copy_before_import(&pool, &dir.0, at(second)).await.unwrap();
        }
        assert_eq!(
            names(&dir.0),
            [
                "manual-2026-12-01-090000.db",
                "preimport-2026-12-01-090002.db",
                "preimport-2026-12-01-090003.db",
                "preimport-2026-12-01-090004.db",
            ]
        );
    }

    #[tokio::test]
    async fn files_that_only_look_like_ours_are_left_alone() {
        let (dir, pool) = setup().await;
        let chosen = dir.0.join("documents");
        std::fs::create_dir_all(&chosen).unwrap();
        for name in ["manual-draft.tmp", "daily-notes.tmp", "manual-guide.db"] {
            std::fs::write(chosen.join(name), "mine").unwrap();
        }
        save_config(&dir.0, &config(false, Some(chosen.clone()))).unwrap();

        backup_if_due(&pool, &dir.0, day(1), Some(21), false).await.unwrap();

        assert_eq!(files(&chosen), ["daily-notes.tmp", "manual-draft.tmp", "manual-guide.db"]);
        assert!(status(&dir.0).latest_ms.is_none());
    }

    #[tokio::test]
    async fn a_half_copy_from_a_failed_run_does_not_block_the_next() {
        let (dir, pool) = setup().await;
        let backups = dir.0.join("backups");
        std::fs::create_dir_all(&backups).unwrap();
        std::fs::write(backups.join("daily-2026-12-01.tmp"), "half a database").unwrap();

        update(&pool, &dir.0, config(true, None), day(1)).await.unwrap();

        assert_eq!(names(&dir.0), ["daily-2026-12-01.db"]);
    }

    #[tokio::test]
    async fn saving_says_when_the_copy_went_to_the_default_folder() {
        let (dir, pool) = setup().await;
        let chosen = dir.0.join("sync");
        std::fs::create_dir_all(chosen.join("daily-2026-12-01.tmp")).unwrap();

        let status = update(&pool, &dir.0, config(true, Some(chosen)), day(1)).await.unwrap();

        assert!(status.unavailable);
        assert_eq!(names(&dir.0), ["daily-2026-12-01.db"]);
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
