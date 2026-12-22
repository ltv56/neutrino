use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::path::Path;

const DEFAULT_DAYS: u32 = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrashConfig {
    /// `None` keeps deleted items until the user removes them.
    pub auto_empty_days: Option<u32>,
}

/// An unreadable file purges nothing: the user may have chosen to keep everything.
pub fn load_config(db_dir: &Path) -> TrashConfig {
    let auto_empty_days = match std::fs::read_to_string(db_dir.join("trash.json")) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(DEFAULT_DAYS),
        Err(_) => None,
        Ok(raw) => serde_json::from_str::<TrashConfig>(&raw)
            .ok()
            .and_then(|c| c.auto_empty_days)
            // 0 would empty everything at once; the UI never offers it.
            .filter(|days| *days > 0),
    };
    TrashConfig { auto_empty_days }
}

pub fn save_config(db_dir: &Path, config: &TrashConfig) -> Result<()> {
    let raw = serde_json::to_string_pretty(config)?;
    let partial = db_dir.join("trash.json.tmp");
    std::fs::write(&partial, raw)
        .and_then(|()| std::fs::rename(&partial, db_dir.join("trash.json")))
        .context("Could not save trash settings")
}
