use sqlx::sqlite::SqlitePoolOptions;
use sqlx::SqlitePool;

async fn migrated_pool() -> SqlitePool {
    // single connection: every new connection to :memory: would be a separate db
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    pool
}

async fn hits(pool: &SqlitePool, table: &str, term: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table} WHERE {table} MATCH ?")))
        .bind(term)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn note_triggers_keep_fts_in_sync() {
    let pool = migrated_pool().await;

    sqlx::query(
        "INSERT INTO notes (id, title, content, created_at, updated_at)
         VALUES ('n1', 'Attention', 'transformers use attention', 'now', 'now')",
    )
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(hits(&pool, "notes_fts", "transformers").await, 1);

    sqlx::query("UPDATE notes SET content = 'convolution only' WHERE id = 'n1'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(hits(&pool, "notes_fts", "transformers").await, 0);
    assert_eq!(hits(&pool, "notes_fts", "convolution").await, 1);

    sqlx::query("DELETE FROM notes WHERE id = 'n1'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(hits(&pool, "notes_fts", "convolution").await, 0);
}

#[tokio::test]
async fn document_triggers_keep_fts_in_sync() {
    let pool = migrated_pool().await;

    sqlx::query(
        "INSERT INTO documents (id, title, file_path, content_type, created_at, updated_at)
         VALUES ('d1', 'Graph Neural Networks', 'a.pdf', 'pdf', 'now', 'now')",
    )
    .execute(&pool)
    .await
    .unwrap();
    assert_eq!(hits(&pool, "documents_fts", "graph").await, 1);

    sqlx::query("UPDATE documents SET title = 'Diffusion Models' WHERE id = 'd1'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(hits(&pool, "documents_fts", "graph").await, 0);
    assert_eq!(hits(&pool, "documents_fts", "diffusion").await, 1);

    sqlx::query("DELETE FROM documents WHERE id = 'd1'")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(hits(&pool, "documents_fts", "diffusion").await, 0);
}

#[tokio::test]
async fn note_search_handles_prefix_and_fts_keywords() {
    use super::repositories::NoteRepository;
    use std::sync::Arc;

    let pool = Arc::new(migrated_pool().await);
    let repo = NoteRepository::new(pool.clone());
    repo.create(
        None,
        None,
        None,
        "Attention".into(),
        "transformers OR AND NOT attention".into(),
        "concept".into(),
    )
    .await
    .unwrap();

    // Prefix search must match "transformers"
    let prefix_hits = repo.search("trans", None, false, None, false, None).await.unwrap();
    assert_eq!(prefix_hits.len(), 1);

    // FTS5 boolean operators (OR/AND/NOT/NEAR) as user input must not cause a syntax error
    let kw_hits = repo.search("OR AND NOT", None, false, None, false, None).await.unwrap();
    assert_eq!(kw_hits.len(), 1);
}

async fn note_hits(pool: &SqlitePool, typed: &str) -> i64 {
    hits(pool, "notes_fts", &crate::core::fts::to_prefix_query(typed)).await
}

#[tokio::test]
async fn partial_words_hyphens_and_unaccented_vietnamese_find_notes() {
    let pool = migrated_pool().await;
    for (id, title, content) in [
        ("n1", "Lab log", "experiments running overnight"),
        ("n2", "Định lý Pythagore", "Đường chéo hình vuông"),
        ("n3", "Transformers", "self-attention layers"),
    ] {
        sqlx::query("INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, 'now', 'now')")
            .bind(id)
            .bind(title)
            .bind(content)
            .execute(&pool)
            .await
            .unwrap();
    }

    assert_eq!(note_hits(&pool, "experimen").await, 1);
    assert_eq!(note_hits(&pool, "runn").await, 1);
    assert_eq!(note_hits(&pool, "dinh ly").await, 1);
    assert_eq!(note_hits(&pool, "định lý").await, 1);
    assert_eq!(note_hits(&pool, "duong cheo").await, 1);
    assert_eq!(note_hits(&pool, "self-attention").await, 1);
    assert_eq!(note_hits(&pool, "self-att").await, 1);
}

#[tokio::test]
async fn page_text_matches_partial_words() {
    let pool = migrated_pool().await;
    sqlx::query("INSERT INTO document_pages_fts (document_id, page_number, text) VALUES ('d1', 1, 'We ran several experiments')")
        .execute(&pool)
        .await
        .unwrap();
    assert_eq!(hits(&pool, "document_pages_fts", &crate::core::fts::to_prefix_query("experimen")).await, 1);
}

#[tokio::test]
async fn note_title_search_matches_titles_only_with_a_limit() {
    use super::repositories::NoteRepository;
    use std::sync::Arc;

    let repo = NoteRepository::new(Arc::new(migrated_pool().await));
    for (title, content) in [
        ("Attention notes", "plain body"),
        ("Diffusion", "attention appears only in this body"),
        ("Định lý Pythagore", ""),
        ("Paper one", ""),
        ("Paper two", ""),
        ("Paper three", ""),
    ] {
        repo.create(None, None, None, title.into(), content.into(), "concept".into())
            .await
            .unwrap();
    }

    let titles = |hits: Vec<crate::database::models::NoteTitleHit>| hits.into_iter().map(|h| h.title).collect::<Vec<_>>();
    assert_eq!(titles(repo.search_titles("atten", 10).await.unwrap()), ["Attention notes"]);
    assert_eq!(titles(repo.search_titles("dinh ly", 10).await.unwrap()), ["Định lý Pythagore"]);
    assert_eq!(repo.search_titles("paper", 2).await.unwrap().len(), 2);
    assert!(repo.search_titles("  ", 10).await.unwrap().is_empty());
    assert!(repo.search_titles("OR NOT", 10).await.unwrap().is_empty());
}
