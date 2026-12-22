use super::DbResult;
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::SqlitePool;
use std::sync::Arc;
use uuid::Uuid;

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct TrashItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub deleted_at: String,
    pub session_title: Option<String>,
    pub document_id: Option<String>,
    pub document_title: Option<String>,
    pub page: Option<i64>,
}

#[derive(Clone)]
pub struct TrashRepository {
    pool: Arc<SqlitePool>,
}

impl TrashRepository {
    pub fn new(pool: Arc<SqlitePool>) -> Self {
        Self { pool }
    }

    pub async fn list(&self) -> DbResult<Vec<TrashItem>> {
        // json_extract fails the whole query on one broken payload.
        let items = sqlx::query_as(
            "SELECT t.id, t.kind, t.title, t.deleted_at, s.title AS session_title,
                    d.id AS document_id, d.title AS document_title, t.page
             FROM (SELECT rowid AS seq, id, kind, title, deleted_at,
                          CASE WHEN json_valid(payload) THEN json_extract(payload, '$.' || kind || '.session_id') END AS session_id,
                          CASE WHEN json_valid(payload) THEN json_extract(payload, '$.highlight.document_id') END AS document_id,
                          CASE WHEN json_valid(payload) THEN json_extract(payload, '$.highlight.page_number') END AS page
                   FROM trash) t
             LEFT JOIN research_sessions s ON s.id = t.session_id
             LEFT JOIN documents d ON d.id = t.document_id
             ORDER BY datetime(t.deleted_at) DESC, t.seq DESC",
        )
        .fetch_all(&*self.pool)
        .await?;
        Ok(items)
    }

    pub async fn delete_forever(&self, id: Uuid) -> DbResult<bool> {
        let done = sqlx::query("DELETE FROM trash WHERE id = ?")
            .bind(id.to_string())
            .execute(&*self.pool)
            .await?;
        Ok(done.rows_affected() > 0)
    }

    pub async fn empty(&self) -> DbResult<u64> {
        let done = sqlx::query("DELETE FROM trash").execute(&*self.pool).await?;
        Ok(done.rows_affected())
    }

    /// Removes what has been in the trash for `days` or longer; `None` keeps everything.
    pub async fn purge_expired(&self, now: DateTime<Utc>, days: Option<u32>) -> DbResult<u64> {
        let Some(days) = days else {
            return Ok(0);
        };
        let done = sqlx::query("DELETE FROM trash WHERE datetime(deleted_at) <= datetime(?, ?)")
            .bind(now.to_rfc3339())
            .bind(format!("-{days} days"))
            .execute(&*self.pool)
            .await?;
        Ok(done.rows_affected())
    }
}
