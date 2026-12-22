use super::document::delete_in_tx;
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

/// What a permanent removal took, and the files left for the caller to delete.
#[derive(Debug, Default)]
pub struct Purged {
    pub items: u64,
    pub files: Vec<String>,
}

enum Scope<'a> {
    One(&'a str),
    All,
    Expired { now: String, age: String },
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

    pub async fn delete_forever(&self, id: Uuid) -> DbResult<Purged> {
        let id = id.to_string();
        self.remove(Scope::One(&id)).await
    }

    pub async fn empty(&self) -> DbResult<Purged> {
        self.remove(Scope::All).await
    }

    /// Removes what has been in the trash for `days` or longer; `None` keeps everything.
    pub async fn purge_expired(&self, now: DateTime<Utc>, days: Option<u32>) -> DbResult<Purged> {
        let Some(days) = days else {
            return Ok(Purged::default());
        };
        self.remove(Scope::Expired { now: now.to_rfc3339(), age: format!("-{days} days") }).await
    }

    /// A document's own rows go with its entry: dropping only the entry would bring it back.
    async fn remove(&self, scope: Scope<'_>) -> DbResult<Purged> {
        let filter = match scope {
            Scope::One(_) => "id = ?1",
            Scope::All => "1 = 1",
            Scope::Expired { .. } => "datetime(deleted_at) <= datetime(?1, ?2)",
        };
        let (first, second) = match &scope {
            Scope::One(id) => (Some(*id), None),
            Scope::All => (None, None),
            Scope::Expired { now, age } => (Some(now.as_str()), Some(age.as_str())),
        };
        // it reads before it writes, and a deferred transaction fails if another write lands between
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let before: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM trash").fetch_one(&mut *tx).await?;

        // filter is one of the fixed fragments above; values go through bind
        let documents: Vec<(String, Option<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT t.id, d.file_path FROM (SELECT id FROM trash WHERE kind = 'document' AND {filter}) t
             LEFT JOIN documents d ON d.id = t.id"
        )))
        .bind(first)
        .bind(second)
        .fetch_all(&mut *tx)
        .await?;
        let mut files = Vec::new();
        for (id, file) in documents {
            delete_in_tx(&mut tx, &id).await?;
            files.extend(file);
        }
        // A copy imported as new can sit at the path of a removed one.
        let mut unused = Vec::new();
        for file in files {
            let used: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM documents WHERE file_path = ?)")
                .bind(&file)
                .fetch_one(&mut *tx)
                .await?;
            if !used {
                unused.push(file);
            }
        }
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM trash WHERE {filter}")))
            .bind(first)
            .bind(second)
            .execute(&mut *tx)
            .await?;

        let after: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM trash").fetch_one(&mut *tx).await?;
        tx.commit().await?;
        Ok(Purged { items: (before - after) as u64, files: unused })
    }
}
