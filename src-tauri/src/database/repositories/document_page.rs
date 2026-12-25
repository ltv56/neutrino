use super::document::DocumentScope;
use super::DbResult;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::sync::Arc;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageText {
    pub page_number: u32,
    pub text: String,
    pub items_json: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PageHit {
    pub document_id: String,
    pub document_title: String,
    pub page_number: u32,
    pub snippet: String,
}

#[derive(Clone)]
pub struct DocumentPageRepository {
    pool: Arc<SqlitePool>,
}

impl DocumentPageRepository {
    pub fn new(pool: Arc<SqlitePool>) -> Self {
        Self { pool }
    }

    pub async fn replace_pages(&self, document_id: Uuid, pages: Vec<PageText>) -> DbResult<()> {
        let id = document_id.to_string();
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM document_pages_fts WHERE document_id = ?")
            .bind(&id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM document_pages WHERE document_id = ?")
            .bind(&id)
            .execute(&mut *tx)
            .await?;

        for page in pages {
            sqlx::query("INSERT INTO document_pages (document_id, page_number, text, items_json) VALUES (?, ?, ?, ?)")
                .bind(&id)
                .bind(page.page_number as i64)
                .bind(&page.text)
                .bind(&page.items_json)
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO document_pages_fts (document_id, page_number, text) VALUES (?, ?, ?)")
                .bind(&id)
                .bind(page.page_number as i64)
                .bind(&page.text)
                .execute(&mut *tx)
                .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn get_page(&self, document_id: Uuid, page_number: u32) -> DbResult<Option<PageText>> {
        let row: Option<(i64, String, Option<String>)> = sqlx::query_as(
            "SELECT page_number, text, items_json FROM document_pages
             WHERE document_id = ? AND page_number = ?",
        )
        .bind(document_id.to_string())
        .bind(page_number as i64)
        .fetch_optional(&*self.pool)
        .await?;

        Ok(row.map(|(n, text, items_json)| PageText { page_number: n as u32, text, items_json }))
    }

    pub async fn get_all_pages(&self, document_id: Uuid) -> DbResult<Vec<PageText>> {
        let rows: Vec<(i64, String, Option<String>)> = sqlx::query_as(
            "SELECT page_number, text, items_json FROM document_pages
             WHERE document_id = ?
             ORDER BY page_number ASC",
        )
        .bind(document_id.to_string())
        .fetch_all(&*self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|(n, text, items_json)| PageText { page_number: n as u32, text, items_json })
            .collect())
    }

    pub async fn search(&self, query: &str, scope: DocumentScope<'_>, limit: u32) -> DbResult<Vec<PageHit>> {
        let fts_query = crate::core::fts::to_prefix_query(query);
        if fts_query.is_empty() {
            return Ok(vec![]);
        }
        let Some((clauses, params)) = scope.clauses() else {
            return Ok(vec![]);
        };
        // a subquery, so a document in two sessions does not repeat its pages
        let scope_sql = if clauses.is_empty() {
            String::new()
        } else {
            format!(
                "AND d.id IN (
                     SELECT d.id FROM live_documents d
                     LEFT JOIN session_documents sd ON d.id = sd.document_id
                     LEFT JOIN research_sessions s ON sd.session_id = s.id
                     WHERE {})",
                clauses.join(" AND ")
            )
        };

        // join on document_pages and documents hides index rows of deleted and trashed documents
        let sql = format!(
            "SELECT f.document_id, d.title, f.page_number, snippet(document_pages_fts, 2, '', '', '...', 12)
             FROM document_pages_fts f
             JOIN document_pages p ON p.document_id = f.document_id AND p.page_number = f.page_number
             JOIN live_documents d ON d.id = p.document_id
             WHERE document_pages_fts MATCH ? {scope_sql}
             ORDER BY rank
             LIMIT ?"
        );
        // sql is built from fixed fragments only; user input goes through bind
        let mut search = sqlx::query_as(sqlx::AssertSqlSafe(sql)).bind(fts_query);
        for param in params {
            search = search.bind(param);
        }
        let rows: Vec<(String, String, i64, String)> = search.bind(limit as i64).fetch_all(&*self.pool).await?;

        Ok(rows
            .into_iter()
            .map(|(document_id, document_title, n, snippet)| PageHit {
                document_id,
                document_title,
                page_number: n as u32,
                snippet,
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn setup() -> (Arc<SqlitePool>, DocumentPageRepository) {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        let pool = Arc::new(pool);
        (pool.clone(), DocumentPageRepository::new(pool))
    }

    async fn add_document(pool: &SqlitePool, title: &str) -> Uuid {
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO documents (id, title, file_path, content_type, created_at, updated_at)
             VALUES (?, ?, 'a.pdf', 'pdf', 'now', 'now')",
        )
        .bind(id.to_string())
        .bind(title)
        .execute(pool)
        .await
        .unwrap();
        id
    }

    fn page(n: u32, text: &str) -> PageText {
        PageText { page_number: n, text: text.to_string(), items_json: None }
    }

    #[tokio::test]
    async fn stores_and_returns_a_page() {
        let (pool, repo) = setup().await;
        let doc = add_document(&pool, "Paper").await;
        repo.replace_pages(doc, vec![page(1, "first page"), page(2, "second page")]).await.unwrap();

        assert_eq!(repo.get_page(doc, 2).await.unwrap(), Some(page(2, "second page")));
        assert_eq!(repo.get_page(doc, 3).await.unwrap(), None);
    }

    #[tokio::test]
    async fn search_finds_page_with_prefix_and_snippet() {
        let (pool, repo) = setup().await;
        let doc = add_document(&pool, "Paper").await;
        repo.replace_pages(doc, vec![page(1, "intro to graphs"), page(2, "transformers use attention")])
            .await
            .unwrap();

        let hits = repo.search("transf", DocumentScope::default(), 10).await.unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].document_id, doc.to_string());
        assert_eq!(hits[0].document_title, "Paper");
        assert_eq!(hits[0].page_number, 2);
        assert!(hits[0].snippet.contains("transformers"));
    }

    #[tokio::test]
    async fn search_handles_hyphens_and_unaccented_vietnamese() {
        let (pool, repo) = setup().await;
        let doc = add_document(&pool, "Attention & Toán").await;
        repo.replace_pages(
            doc,
            vec![
                page(1, "We use self-attention layers"),
                page(2, "Định lý Pythagore về đường chéo"),
            ],
        )
        .await
        .unwrap();

        let hyphen_hits = repo.search("self-attention", DocumentScope::default(), 10).await.unwrap();
        assert_eq!(hyphen_hits.len(), 1);
        assert_eq!(hyphen_hits[0].page_number, 1);
        assert_eq!(hyphen_hits[0].document_title, "Attention & Toán");

        let vn_hits = repo.search("dinh ly", DocumentScope::default(), 10).await.unwrap();
        assert_eq!(vn_hits.len(), 1);
        assert_eq!(vn_hits[0].page_number, 2);
    }

    #[tokio::test]
    async fn replace_drops_old_text_from_table_and_index() {
        let (pool, repo) = setup().await;
        let doc = add_document(&pool, "Paper").await;
        repo.replace_pages(doc, vec![page(1, "old words"), page(2, "more old")]).await.unwrap();
        repo.replace_pages(doc, vec![page(1, "fresh words")]).await.unwrap();

        assert!(repo.search("old", DocumentScope::default(), 10).await.unwrap().is_empty());
        assert_eq!(repo.search("fresh", DocumentScope::default(), 10).await.unwrap().len(), 1);
        assert_eq!(repo.get_page(doc, 2).await.unwrap(), None);
    }

    #[tokio::test]
    async fn search_spans_documents_and_respects_limit() {
        let (pool, repo) = setup().await;
        let a = add_document(&pool, "A").await;
        let b = add_document(&pool, "B").await;
        repo.replace_pages(a, vec![page(1, "attention is key"), page(2, "attention again")]).await.unwrap();
        repo.replace_pages(b, vec![page(1, "attention elsewhere")]).await.unwrap();

        assert_eq!(repo.search("attention", DocumentScope::default(), 10).await.unwrap().len(), 3);
        assert_eq!(repo.search("attention", DocumentScope::default(), 2).await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn deleted_documents_do_not_show_up_in_search() {
        let (pool, repo) = setup().await;
        let doc = add_document(&pool, "Paper").await;
        repo.replace_pages(doc, vec![page(1, "ephemeral content")]).await.unwrap();
        sqlx::query("DELETE FROM documents WHERE id = ?")
            .bind(doc.to_string())
            .execute(&*pool)
            .await
            .unwrap();

        assert!(repo.search("ephemeral", DocumentScope::default(), 10).await.unwrap().is_empty());
    }

    async fn indexed(pool: &SqlitePool) -> Vec<String> {
        sqlx::query_scalar("SELECT text FROM document_pages_fts ORDER BY text").fetch_all(pool).await.unwrap()
    }

    #[tokio::test]
    async fn a_deleted_document_leaves_no_text_in_the_index() {
        let (pool, repo) = setup().await;
        let gone = add_document(&pool, "Gone").await;
        let kept = add_document(&pool, "Kept").await;
        repo.replace_pages(gone, vec![page(1, "secret one"), page(2, "secret two")]).await.unwrap();
        repo.replace_pages(kept, vec![page(1, "still here")]).await.unwrap();

        sqlx::query("DELETE FROM documents WHERE id = ?").bind(gone.to_string()).execute(&*pool).await.unwrap();
        assert_eq!(indexed(&pool).await, ["still here"]);
    }

    #[tokio::test]
    async fn the_migration_clears_what_earlier_deletions_left() {
        let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        let all = sqlx::migrate!("./migrations");
        for migration in all.iter().filter(|m| m.version < 28) {
            sqlx::raw_sql(migration.sql.clone()).execute(&pool).await.unwrap();
        }
        let kept = add_document(&pool, "Kept").await.to_string();
        for (id, text) in [(kept.as_str(), "still here"), ("deleted-long-ago", "left behind")] {
            sqlx::query("INSERT INTO document_pages_fts (document_id, page_number, text) VALUES (?, 1, ?)")
                .bind(id)
                .bind(text)
                .execute(&pool)
                .await
                .unwrap();
        }
        for migration in all.iter().filter(|m| m.version >= 28) {
            sqlx::raw_sql(migration.sql.clone()).execute(&pool).await.unwrap();
        }
        assert_eq!(indexed(&pool).await, ["still here"]);
    }

    #[tokio::test]
    async fn punctuation_only_query_returns_nothing_instead_of_failing() {
        let (_pool, repo) = setup().await;
        assert!(repo.search("\"-*", DocumentScope::default(), 10).await.unwrap().is_empty());
    }

    async fn add_session(pool: &SqlitePool, title: &str) -> Uuid {
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO research_sessions (id, title, created_at, updated_at) VALUES (?, ?, 'now', 'now')")
            .bind(id.to_string())
            .bind(title)
            .execute(pool)
            .await
            .unwrap();
        id
    }

    async fn link(pool: &SqlitePool, session: Uuid, doc: Uuid) {
        sqlx::query("INSERT INTO session_documents (session_id, document_id, added_at) VALUES (?, ?, 'now')")
            .bind(session.to_string())
            .bind(doc.to_string())
            .execute(pool)
            .await
            .unwrap();
    }

    async fn titles(repo: &DocumentPageRepository, scope: DocumentScope<'_>) -> Vec<String> {
        let mut found: Vec<String> =
            repo.search("retention", scope, 10).await.unwrap().into_iter().map(|h| h.document_title).collect();
        found.sort();
        found
    }

    #[tokio::test]
    async fn search_respects_location_path_and_type() {
        let (pool, repo) = setup().await;
        let mine = add_document(&pool, "Mine").await;
        let theirs = add_document(&pool, "Theirs").await;
        let loose = add_document(&pool, "Loose").await;
        for doc in [mine, theirs, loose] {
            repo.replace_pages(doc, vec![page(1, "retention of facts")]).await.unwrap();
        }
        sqlx::query("UPDATE documents SET file_path = 'thesis/loose.pdf' WHERE id = ?")
            .bind(loose.to_string())
            .execute(&*pool)
            .await
            .unwrap();
        let current = add_session(&pool, "Memory").await;
        let other = add_session(&pool, "Sleep").await;
        link(&pool, current, mine).await;
        link(&pool, other, mine).await;
        link(&pool, other, theirs).await;

        let at = |location, location_negate| DocumentScope {
            location: Some(location),
            location_negate,
            current_session_id: Some(current),
            ..Default::default()
        };
        assert_eq!(titles(&repo, at("current", false)).await, ["Mine"]);
        // in two sessions, still one hit
        assert_eq!(titles(&repo, at("sessions", false)).await, ["Mine", "Theirs"]);
        assert_eq!(titles(&repo, at("sessions", true)).await, ["Loose"]);
        assert_eq!(titles(&repo, at("vault", false)).await, ["Loose"]);
        assert_eq!(titles(&repo, at("sleep", false)).await, ["Mine", "Theirs"]);
        let no_session = DocumentScope { location: Some("current"), ..Default::default() };
        assert!(titles(&repo, no_session).await.is_empty());

        let path = |path_negate| DocumentScope { path: Some("thesis"), path_negate, ..Default::default() };
        assert_eq!(titles(&repo, path(false)).await, ["Loose"]);
        assert_eq!(titles(&repo, path(true)).await, ["Mine", "Theirs"]);

        let markdown = DocumentScope { type_: Some("md"), ..Default::default() };
        assert!(titles(&repo, markdown).await.is_empty());
    }
}
