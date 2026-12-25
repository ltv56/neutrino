use super::DbResult;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::sync::Arc;
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
pub struct PaperReference {
    pub text: String,
    /// Two references that share a key are the same work.
    pub keys: Vec<String>,
}

/// Another paper with a reference known by `key`.
#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow)]
pub struct CitingPaper {
    pub key: String,
    pub id: String,
    pub title: String,
}

#[derive(Clone)]
pub struct PaperReferenceRepository {
    pool: Arc<SqlitePool>,
}

impl PaperReferenceRepository {
    pub fn new(pool: Arc<SqlitePool>) -> Self {
        Self { pool }
    }

    pub async fn replace(&self, document_id: Uuid, references: Vec<PaperReference>) -> DbResult<()> {
        let id = document_id.to_string();
        let mut tx = self.pool.begin().await?;
        // takes the keys with it
        sqlx::query("DELETE FROM paper_references WHERE document_id = ?").bind(&id).execute(&mut *tx).await?;
        sqlx::query("UPDATE documents SET reference_count = ? WHERE id = ?")
            .bind(references.len() as i64)
            .bind(&id)
            .execute(&mut *tx)
            .await?;
        for (position, reference) in references.iter().enumerate() {
            sqlx::query("INSERT INTO paper_references (document_id, position, text) VALUES (?, ?, ?)")
                .bind(&id)
                .bind(position as i64)
                .bind(&reference.text)
                .execute(&mut *tx)
                .await?;
            for key in &reference.keys {
                sqlx::query("INSERT OR IGNORE INTO reference_keys (key, document_id, position) VALUES (?, ?, ?)")
                    .bind(key)
                    .bind(&id)
                    .bind(position as i64)
                    .execute(&mut *tx)
                    .await?;
            }
        }
        tx.commit().await?;
        Ok(())
    }

    /// The papers, other than `document_id`, that cite a work with one of these keys.
    pub async fn citing(&self, document_id: Uuid, keys: &[String]) -> DbResult<Vec<CitingPaper>> {
        let papers = sqlx::query_as(
            "SELECT DISTINCT k.key, d.id, COALESCE(NULLIF(d.paper_title, ''), d.title) AS title
             FROM reference_keys k
             JOIN live_documents d ON d.id = k.document_id
             WHERE k.key IN (SELECT value FROM json_each(?)) AND d.id <> ?
             ORDER BY title, d.id",
        )
        .bind(serde_json::json!(keys).to_string())
        .bind(document_id.to_string())
        .fetch_all(&*self.pool)
        .await?;
        Ok(papers)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::repositories::DocumentRepository;
    use sqlx::sqlite::SqlitePoolOptions;

    struct Env {
        pool: Arc<SqlitePool>,
        documents: DocumentRepository,
        references: PaperReferenceRepository,
    }

    async fn setup() -> Env {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        Env {
            documents: DocumentRepository::new(pool.clone()),
            references: PaperReferenceRepository::new(pool.clone()),
            pool,
        }
    }

    impl Env {
        async fn paper(&self, name: &str, cited: &[&[&str]]) -> Uuid {
            let path = format!("{name}.pdf");
            let doc = self.documents.create_with_metadata(name.into(), path, "pdf".into(), None).await.unwrap();
            self.references.replace(doc.id, cited.iter().map(|keys| reference(keys)).collect()).await.unwrap();
            doc.id
        }

        async fn citing(&self, paper: Uuid, keys: &[&str]) -> Vec<(String, String)> {
            let found = self.references.citing(paper, &owned(keys)).await.unwrap();
            found.into_iter().map(|p| (p.key, p.title)).collect()
        }

        async fn rows(&self, table: &'static str) -> i64 {
            let sql = format!("SELECT COUNT(*) FROM {table}");
            sqlx::query_scalar(sqlx::AssertSqlSafe(sql)).fetch_one(&*self.pool).await.unwrap()
        }
    }

    fn owned(keys: &[&str]) -> Vec<String> {
        keys.iter().map(|key| key.to_string()).collect()
    }

    fn reference(keys: &[&str]) -> PaperReference {
        PaperReference { text: "Lee A. 2016. A title.".into(), keys: owned(keys) }
    }

    fn pair(key: &str, title: &str) -> (String, String) {
        (key.to_string(), title.to_string())
    }

    #[tokio::test]
    async fn finds_the_other_papers_that_cite_the_same_work() {
        let env = setup().await;
        let open = env.paper("open", &[&["doi:1", "title:a"], &["title:b"]]).await;
        env.paper("second", &[&["title:x"], &["title:a"]]).await;
        let third = env.paper("third", &[&["doi:1"]]).await;
        env.documents.set_paper_title(third, "A Printed Title").await.unwrap();

        let found = env.citing(open, &["doi:1", "title:a", "title:b"]).await;
        assert_eq!(found, [pair("doi:1", "A Printed Title"), pair("title:a", "second")]);
        assert!(env.citing(open, &[]).await.is_empty());
    }

    #[tokio::test]
    async fn a_paper_that_lists_a_work_twice_counts_once() {
        let env = setup().await;
        let open = env.paper("open", &[]).await;
        env.paper("twice", &[&["doi:1"], &["doi:1"], &["doi:1", "doi:1"]]).await;
        assert_eq!(env.citing(open, &["doi:1"]).await, [pair("doi:1", "twice")]);
    }

    #[tokio::test]
    async fn reading_again_replaces_and_none_is_not_the_same_as_unread() {
        let env = setup().await;
        let open = env.paper("open", &[]).await;
        let other = env.paper("other", &[&["doi:1"], &["doi:2"]]).await;
        env.documents.create_with_metadata("unread".into(), "u.pdf".into(), "pdf".into(), None).await.unwrap();
        env.references.replace(other, vec![reference(&["doi:3"])]).await.unwrap();

        assert_eq!(env.citing(open, &["doi:1", "doi:2", "doi:3"]).await, [pair("doi:3", "other")]);
        let mut counts: Vec<_> = env.documents.papers().await.unwrap().into_iter().map(|p| p.reference_count).collect();
        counts.sort();
        assert_eq!(counts, [None, Some(0), Some(1)]);
    }

    #[tokio::test]
    async fn a_trashed_paper_does_not_count_and_a_deleted_one_leaves_nothing() {
        let env = setup().await;
        let open = env.paper("open", &[]).await;
        let other = env.paper("other", &[&["doi:1"]]).await;
        env.documents.trash(other).await.unwrap();
        assert!(env.citing(open, &["doi:1"]).await.is_empty());

        sqlx::query("DELETE FROM documents WHERE id = ?").bind(other.to_string()).execute(&*env.pool).await.unwrap();
        assert_eq!((env.rows("paper_references").await, env.rows("reference_keys").await), (0, 0));
    }

    #[tokio::test]
    async fn a_paper_that_is_gone_is_an_error_and_saves_nothing() {
        let env = setup().await;
        assert!(env.references.replace(Uuid::new_v4(), vec![reference(&["doi:1"])]).await.is_err());
        assert_eq!(env.rows("paper_references").await, 0);
    }
}
