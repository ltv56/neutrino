use super::{DbResult, DatabaseError};
use super::super::models::*;
use chrono::{DateTime, Utc};
use sqlx::SqlitePool;
use std::sync::Arc;
use uuid::Uuid;

// Same title and goal as the frontend's getOrCreateQuickNotesSession (src/services/sessions.ts).
pub(crate) const QUICK_NOTES_TITLE: &str = "Quick Notes";
const QUICK_NOTES_GOAL: &str = "Default session for quick notes and standalone notes";

/// `name`, or `name (2)`, `name (3)`... when it is already taken.
pub(super) fn unique_name(name: &str, taken: &std::collections::HashSet<String>) -> String {
    if !taken.contains(name) {
        return name.to_string();
    }
    (2u64..)
        .map(|n| format!("{} ({})", name, n))
        .find(|c| !taken.contains(c))
        .expect("unbounded range always yields a free name")
}

#[derive(Clone)]
pub struct SessionRepository {
    pool: Arc<SqlitePool>,
}

impl SessionRepository {
    pub fn new(pool: Arc<SqlitePool>) -> Self {
        Self { pool }
    }

    pub async fn create(&self, title: String, goal: Option<String>) -> DbResult<ResearchSession> {
        let session_id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        let session_id_str = session_id.to_string();

        sqlx::query!(
            r#"
            INSERT INTO research_sessions (id, title, goal, phase, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            "#,
            session_id_str,
            title,
            goal,
            "exploration",
            now_str,
            now_str
        )
        .execute(&*self.pool)
        .await?;

        Ok(ResearchSession {
            id: session_id,
            title,
            goal,
            phase: "exploration".to_string(),
            context_state: None,
            created_at: now,
            updated_at: now,
        })
    }

    pub async fn find_all(&self) -> DbResult<Vec<ResearchSession>> {
        let rows = sqlx::query_as!(
            ResearchSessionRow,
            "SELECT id, title, goal, phase, context_state, created_at, updated_at
             FROM research_sessions ORDER BY updated_at DESC"
        )
        .fetch_all(&*self.pool)
        .await?;

        let mut sessions = Vec::new();
        for row in rows {
            // Extract values first to avoid ownership issues
            let id_value = row.id.as_ref().ok_or_else(|| DatabaseError::InvalidUuid {
                value: "null".to_string(),
            })?;
            let created_at_value =
                row.created_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;
            let updated_at_value =
                row.updated_at
                    .as_ref()
                    .ok_or_else(|| DatabaseError::InvalidDateTime {
                        value: "null".to_string(),
                    })?;

            let session = ResearchSession {
                id: self.parse_uuid(id_value)?,
                title: row.title.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing title".to_string(),
                })?,
                goal: row.goal,
                phase: row.phase.ok_or_else(|| DatabaseError::InternalError {
                    message: "Missing phase".to_string(),
                })?,
                context_state: row.context_state,
                created_at: self.parse_datetime(created_at_value)?,
                updated_at: self.parse_datetime(updated_at_value)?,
            };
            sessions.push(session);
        }

        Ok(sessions)
    }

    pub async fn update(&self, id: Uuid, title: String, goal: Option<String>) -> DbResult<()> {
        let now_str = Utc::now().to_rfc3339();
        let id_str = id.to_string();

        let result = sqlx::query!(
            "UPDATE research_sessions SET title = ?, goal = ?, updated_at = ? WHERE id = ?",
            title,
            goal,
            now_str,
            id_str
        )
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::SessionNotFound { id: id.to_string() });
        }

        Ok(())
    }

    pub async fn update_phase(&self, id: Uuid, phase: String) -> DbResult<()> {
        let now_str = Utc::now().to_rfc3339();
        let id_str = id.to_string();

        let result = sqlx::query!(
            "UPDATE research_sessions SET phase = ?, updated_at = ? WHERE id = ?",
            phase,
            now_str,
            id_str
        )
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::SessionNotFound { id: id.to_string() });
        }

        Ok(())
    }

    pub async fn delete(&self, id: Uuid) -> DbResult<bool> {
        let mut tx = self.pool.begin().await?;
        let id_str = id.to_string();

        let title: Option<String> =
            sqlx::query_scalar("SELECT title FROM research_sessions WHERE id = ?")
                .bind(&id_str)
                .fetch_optional(&mut *tx)
                .await?;
        if title.as_deref() == Some(QUICK_NOTES_TITLE) {
            return Err(DatabaseError::InternalError {
                message: "Quick Notes is the default fallback session and cannot be deleted"
                    .to_string(),
            });
        }

        let result = sqlx::query("DELETE FROM research_sessions WHERE id = ?")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;

        // notes.session_id is ON DELETE SET NULL; adopt orphans in the same transaction
        // so a failure rolls back the session delete rather than stranding NULL-session notes.
        Self::adopt_orphan_notes_in_tx(&mut tx).await?;

        tx.commit().await?;
        Ok(result.rows_affected() > 0)
    }

    /// Moves notes without a session into "Quick Notes" (created if missing), renaming
    /// any titles that collide with existing notes in Quick Notes. Returns how many moved.
    pub async fn adopt_orphan_notes(&self) -> DbResult<u64> {
        let mut tx = self.pool.begin().await?;
        let moved = Self::adopt_orphan_notes_in_tx(&mut tx).await?;
        tx.commit().await?;
        Ok(moved)
    }

    /// Id of the "Quick Notes" session, created if missing.
    pub(super) async fn quick_notes_in_tx(
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    ) -> DbResult<String> {
        // One statement, so two callers can't both create the session.
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT INTO research_sessions (id, title, goal, phase, created_at, updated_at)
             SELECT ?1, ?2, ?3, 'exploration', ?4, ?4
             WHERE NOT EXISTS (SELECT 1 FROM research_sessions WHERE title = ?2)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(QUICK_NOTES_TITLE)
        .bind(QUICK_NOTES_GOAL)
        .bind(&now)
        .execute(&mut **tx)
        .await?;

        Ok(sqlx::query_scalar(
            "SELECT id FROM research_sessions WHERE title = ? ORDER BY created_at LIMIT 1",
        )
        .bind(QUICK_NOTES_TITLE)
        .fetch_one(&mut **tx)
        .await?)
    }

    pub(crate) async fn adopt_orphan_notes_in_tx(
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    ) -> DbResult<u64> {
        let orphans: Vec<(String, String)> = sqlx::query_as(
            "SELECT id, title FROM notes WHERE session_id IS NULL ORDER BY created_at ASC, id ASC",
        )
        .fetch_all(&mut **tx)
        .await?;

        // folders.session_id is ON DELETE SET NULL too; a note keeps its folder_id, so the folder must follow.
        let orphan_folders: Vec<(String, String)> = sqlx::query_as(
            "SELECT id, name FROM folders WHERE session_id IS NULL ORDER BY created_at ASC, id ASC",
        )
        .fetch_all(&mut **tx)
        .await?;

        if orphans.is_empty() && orphan_folders.is_empty() {
            return Ok(0);
        }

        let quick_id = Self::quick_notes_in_tx(tx).await?;

        let folder_names: Vec<String> =
            sqlx::query_scalar("SELECT name FROM folders WHERE session_id = ?")
                .bind(&quick_id)
                .fetch_all(&mut **tx)
                .await?;
        let mut taken_folders: std::collections::HashSet<String> = folder_names.into_iter().collect();
        for (folder_id, name) in orphan_folders {
            let final_name = unique_name(&name, &taken_folders);
            taken_folders.insert(final_name.clone());
            sqlx::query("UPDATE folders SET session_id = ?, name = ? WHERE id = ?")
                .bind(&quick_id)
                .bind(&final_name)
                .bind(&folder_id)
                .execute(&mut **tx)
                .await?;
        }

        let existing_titles: Vec<String> =
            sqlx::query_scalar("SELECT title FROM notes WHERE session_id = ?")
                .bind(&quick_id)
                .fetch_all(&mut **tx)
                .await?;
        let mut taken: std::collections::HashSet<String> = existing_titles.into_iter().collect();

        let mut moved: u64 = 0;
        for (note_id, orig_title) in orphans {
            let final_title = unique_name(&orig_title, &taken);
            taken.insert(final_title.clone());

            moved += sqlx::query("UPDATE notes SET session_id = ?, title = ? WHERE id = ?")
                .bind(&quick_id)
                .bind(&final_title)
                .bind(&note_id)
                .execute(&mut **tx)
                .await?
                .rows_affected();
        }

        // A note whose folder lives in another session would be listed nowhere.
        sqlx::query(
            "UPDATE notes SET folder_id = NULL
             WHERE session_id = ?1 AND folder_id IS NOT NULL
               AND folder_id NOT IN (SELECT id FROM folders WHERE session_id = ?1)",
        )
        .bind(&quick_id)
        .execute(&mut **tx)
        .await?;

        Ok(moved)
    }

    pub async fn save_context_snapshot(&self, id: Uuid, snapshot: &crate::database::models::ContextSnapshot) -> DbResult<()> {
        let now_str = chrono::Utc::now().to_rfc3339();
        let id_str = id.to_string();
        let snapshot_json = serde_json::to_string(snapshot)
            .map_err(|e| DatabaseError::InternalError {
                message: format!("Failed to serialize context snapshot: {}", e),
            })?;

        let result = sqlx::query!(
            "UPDATE research_sessions SET context_state = ?, updated_at = ? WHERE id = ?",
            snapshot_json,
            now_str,
            id_str
        )
        .execute(&*self.pool)
        .await?;

        if result.rows_affected() == 0 {
            return Err(DatabaseError::SessionNotFound { id: id.to_string() });
        }

        Ok(())
    }

    pub async fn get_context_snapshot(&self, id: Uuid) -> DbResult<Option<crate::database::models::ContextSnapshot>> {
        let id_str = id.to_string();
        let row = sqlx::query!(
            "SELECT context_state FROM research_sessions WHERE id = ?",
            id_str
        )
        .fetch_optional(&*self.pool)
        .await?;

        let Some(row) = row else {
            return Ok(None);
        };

        let Some(context_state) = row.context_state else {
            return Ok(None);
        };

        let snapshot = serde_json::from_str(&context_state)
            .map_err(|e| DatabaseError::InternalError {
                message: format!("Failed to deserialize context snapshot: {}", e),
            })?;

        Ok(Some(snapshot))
    }

    // Helper methods
    fn parse_uuid(&self, uuid_str: &str) -> DbResult<Uuid> {
        Uuid::parse_str(uuid_str).map_err(|_e| DatabaseError::InvalidUuid {
            value: uuid_str.to_string(),
        })
    }

    fn parse_datetime(&self, datetime_str: &str) -> DbResult<DateTime<Utc>> {
        if datetime_str.is_empty() {
            return Ok(Utc::now());
        }
        DateTime::parse_from_rfc3339(datetime_str)
            .map(|dt| dt.with_timezone(&Utc))
            .map_err(|_| DatabaseError::InvalidDateTime {
                value: datetime_str.to_string(),
            })
    }
}

// Row structs so SQLx maps types correctly: all TEXT fields are Option<String>
#[derive(Debug)]
struct ResearchSessionRow {
    pub id: Option<String>,
    pub title: Option<String>,
    pub goal: Option<String>,
    pub phase: Option<String>,
    pub context_state: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}
