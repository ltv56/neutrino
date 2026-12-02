use sqlx::sqlite::SqlitePoolOptions;
use sqlx::SqlitePool;

const STRIP_SQL: &str = include_str!("../../migrations/016_strip_duplicate_note_title.sql");

async fn pool() -> SqlitePool {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    pool
}

async fn add_note(pool: &SqlitePool, id: &str, title: &str, content: &str) {
    sqlx::query("INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, 'then', 'then')")
        .bind(id)
        .bind(title)
        .bind(content)
        .execute(pool)
        .await
        .unwrap();
}

async fn content(pool: &SqlitePool, id: &str) -> String {
    sqlx::query_scalar("SELECT content FROM notes WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn strip(pool: &SqlitePool) {
    sqlx::raw_sql(STRIP_SQL).execute(pool).await.unwrap();
}

#[tokio::test]
async fn removes_a_first_line_h1_that_repeats_the_title() {
    let pool = pool().await;
    add_note(&pool, "lf", "Self-attention", "# Self-attention\n\nBody text").await;
    add_note(&pool, "crlf", "Masked LM", "# Masked LM\r\n\r\nBody text").await;
    add_note(&pool, "only", "Empty", "# Empty").await;
    add_note(&pool, "spaced", "Many", "# Many\n\n\n\nBody").await;
    strip(&pool).await;

    assert_eq!(content(&pool, "lf").await, "Body text");
    assert_eq!(content(&pool, "crlf").await, "Body text");
    assert_eq!(content(&pool, "only").await, "");
    assert_eq!(content(&pool, "spaced").await, "Body");
}

#[tokio::test]
async fn keeps_everything_that_is_not_an_exact_duplicate_title() {
    let pool = pool().await;
    let keep = [
        ("other", "Self-attention", "# Something else\n\nBody"),
        ("h2", "Self-attention", "## Self-attention\n\nBody"),
        ("longer", "Self-attention", "# Self-attention in depth\n\nBody"),
        ("later", "Self-attention", "Intro\n\n# Self-attention\n\nBody"),
        ("case", "Self-attention", "# self-attention\n\nBody"),
        ("wild", "50%", "# 5000\n\nBody"),
    ];
    for (id, title, body) in keep {
        add_note(&pool, id, title, body).await;
    }
    strip(&pool).await;

    for (id, _, body) in keep {
        assert_eq!(content(&pool, id).await, body, "{id} changed");
    }
}

#[tokio::test]
async fn leaves_the_modified_time_and_the_search_index_correct() {
    let pool = pool().await;
    add_note(&pool, "n", "Self-attention", "# Self-attention\n\nquerykey body").await;
    strip(&pool).await;

    let updated: String = sqlx::query_scalar("SELECT updated_at FROM notes WHERE id = 'n'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(updated, "then");
    let hits: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM notes_fts WHERE notes_fts MATCH 'querykey'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(hits, 1);
    let stale: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM notes_fts WHERE content LIKE '# Self%'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(stale, 0);
}
