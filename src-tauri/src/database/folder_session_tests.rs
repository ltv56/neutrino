use super::repositories::{FolderRepository, SessionRepository};
use sqlx::sqlite::SqlitePoolOptions;
use std::sync::Arc;

#[tokio::test]
async fn migration_017_assigns_folders_to_note_session_and_empty_folders_to_quick_notes() {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();

    // Run migrations 001..=016 first so we can seed pre-017 folders without session_id.
    let migrator = sqlx::migrate!("./migrations");
    for m in migrator.iter().filter(|m| m.version <= 16) {
        sqlx::raw_sql(m.sql.clone()).execute(&pool).await.unwrap();
    }

    let pool = Arc::new(pool);
    let sessions = SessionRepository::new(pool.clone());
    let thesis = sessions.create("Thesis".into(), None).await.unwrap();

    let f_with_note = uuid::Uuid::new_v4().to_string();
    let f_empty = uuid::Uuid::new_v4().to_string();
    sqlx::query("INSERT INTO folders (id, name, created_at, updated_at) VALUES (?, 'Lit Review', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')")
        .bind(&f_with_note)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO folders (id, name, created_at, updated_at) VALUES (?, 'Scratch', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')")
        .bind(&f_empty)
        .execute(&*pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO notes (id, session_id, folder_id, title, content, created_at, updated_at)
         VALUES ('n1', ?, ?, 'Paper 1', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
    )
    .bind(thesis.id.to_string())
    .bind(&f_with_note)
    .execute(&*pool)
    .await
    .unwrap();

    // Now run migration 017.
    let m17 = migrator.iter().find(|m| m.version == 17).expect("migration 017 exists");
    sqlx::raw_sql(m17.sql.clone()).execute(&*pool).await.unwrap();

    let folders = FolderRepository::new(pool.clone());
    let thesis_folders = folders.find_by_session(thesis.id).await.unwrap();
    assert_eq!(thesis_folders.len(), 1);
    assert_eq!(thesis_folders[0].name, "Lit Review");

    let quick_id: String =
        sqlx::query_scalar("SELECT id FROM research_sessions WHERE title = 'Quick Notes'")
            .fetch_one(&*pool)
            .await
            .unwrap();
    let quick_uuid = uuid::Uuid::parse_str(&quick_id).unwrap();
    let quick_folders = folders.find_by_session(quick_uuid).await.unwrap();
    assert_eq!(quick_folders.len(), 1);
    assert_eq!(quick_folders[0].name, "Scratch");
}

#[tokio::test]
async fn folders_are_isolated_per_session() {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    let pool = Arc::new(pool);

    let sessions = SessionRepository::new(pool.clone());
    let s1 = sessions.create("Session A".into(), None).await.unwrap();
    let s2 = sessions.create("Session B".into(), None).await.unwrap();

    let folders = FolderRepository::new(pool.clone());
    folders.create("Folder A".into(), None, Some(s1.id)).await.unwrap();
    folders.create("Folder B".into(), None, Some(s2.id)).await.unwrap();

    let a = folders.find_by_session(s1.id).await.unwrap();
    let b = folders.find_by_session(s2.id).await.unwrap();
    assert_eq!(a.len(), 1);
    assert_eq!(a[0].name, "Folder A");
    assert_eq!(b.len(), 1);
    assert_eq!(b[0].name, "Folder B");
}

#[tokio::test]
async fn migration_018_unfiles_notes_whose_folder_is_in_another_session() {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
    let migrator = sqlx::migrate!("./migrations");
    for m in migrator.iter().filter(|m| m.version <= 17) {
        sqlx::raw_sql(m.sql.clone()).execute(&pool).await.unwrap();
    }
    let pool = Arc::new(pool);
    let sessions = SessionRepository::new(pool.clone());
    let a = sessions.create("Thesis A".into(), None).await.unwrap().id.to_string();
    let b = sessions.create("Thesis B".into(), None).await.unwrap().id.to_string();
    sqlx::query("INSERT INTO research_sessions (id, title, goal, phase, created_at, updated_at) VALUES ('q', 'Quick Notes', 'Quick captured notes and ideas', 'exploration', 'then', 'then')")
        .execute(&*pool).await.unwrap();
    sqlx::query("INSERT INTO folders (id, name, session_id, created_at, updated_at) VALUES ('f', 'Shared', ?, 'then', 'then')")
        .bind(&a).execute(&*pool).await.unwrap();
    for (id, session) in [("na", &a), ("nb", &b)] {
        sqlx::query("INSERT INTO notes (id, session_id, folder_id, title, content, created_at, updated_at) VALUES (?, ?, 'f', ?, '', 'then', 'then')")
            .bind(id).bind(session).bind(id).execute(&*pool).await.unwrap();
    }

    let m18 = migrator.iter().find(|m| m.version == 18).expect("migration 018 exists");
    sqlx::raw_sql(m18.sql.clone()).execute(&*pool).await.unwrap();

    let folder_of = |id: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, Option<String>>("SELECT folder_id FROM notes WHERE id = ?")
                .bind(id).fetch_one(&*pool).await.unwrap()
        }
    };
    assert_eq!(folder_of("na").await, Some("f".to_string()));
    assert_eq!(folder_of("nb").await, None);
    let goal: String = sqlx::query_scalar("SELECT goal FROM research_sessions WHERE id = 'q'")
        .fetch_one(&*pool).await.unwrap();
    assert_eq!(goal, "Default session for quick notes and standalone notes");
}
