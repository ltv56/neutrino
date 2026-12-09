use super::repositories::SessionRepository;
use sqlx::sqlite::SqlitePoolOptions;
use sqlx::SqlitePool;
use std::sync::Arc;

async fn setup() -> (Arc<SqlitePool>, SessionRepository) {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    let pool = Arc::new(pool);
    (pool.clone(), SessionRepository::new(pool))
}

async fn add_note_titled(pool: &SqlitePool, id: &str, title: &str, session_id: Option<&str>) {
    sqlx::query("INSERT INTO notes (id, session_id, title, content, created_at, updated_at) VALUES (?, ?, ?, '', 'then', 'then')")
        .bind(id)
        .bind(session_id)
        .bind(title)
        .execute(pool)
        .await
        .unwrap();
}

async fn add_note(pool: &SqlitePool, id: &str, session_id: Option<&str>) {
    add_note_titled(pool, id, id, session_id).await;
}

async fn title_of(pool: &SqlitePool, note_id: &str) -> String {
    sqlx::query_scalar("SELECT title FROM notes WHERE id = ?")
        .bind(note_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn session_of(pool: &SqlitePool, note_id: &str) -> Option<String> {
    sqlx::query_scalar("SELECT session_id FROM notes WHERE id = ?")
        .bind(note_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn quick_notes_ids(pool: &SqlitePool) -> Vec<String> {
    sqlx::query_scalar("SELECT id FROM research_sessions WHERE title = 'Quick Notes'")
        .fetch_all(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn moves_orphan_notes_into_the_existing_quick_notes_session() {
    let (pool, sessions) = setup().await;
    let quick = sessions.create("Quick Notes".into(), None).await.unwrap();
    let other = sessions.create("Thesis".into(), None).await.unwrap();
    add_note(&pool, "orphan", None).await;
    add_note(&pool, "kept", Some(&other.id.to_string())).await;

    assert_eq!(sessions.adopt_orphan_notes().await.unwrap(), 1);

    assert_eq!(session_of(&pool, "orphan").await, Some(quick.id.to_string()));
    assert_eq!(session_of(&pool, "kept").await, Some(other.id.to_string()));
    assert_eq!(quick_notes_ids(&pool).await.len(), 1);
}

#[tokio::test]
async fn creates_one_quick_notes_session_when_missing() {
    let (pool, sessions) = setup().await;
    add_note(&pool, "a", None).await;
    add_note(&pool, "b", None).await;

    assert_eq!(sessions.adopt_orphan_notes().await.unwrap(), 2);
    assert_eq!(sessions.adopt_orphan_notes().await.unwrap(), 0);

    let ids = quick_notes_ids(&pool).await;
    assert_eq!(ids.len(), 1);
    assert_eq!(session_of(&pool, "a").await, Some(ids[0].clone()));
    assert_eq!(session_of(&pool, "b").await, Some(ids[0].clone()));
}

#[tokio::test]
async fn creates_nothing_when_no_note_is_orphaned() {
    let (pool, sessions) = setup().await;
    assert_eq!(sessions.adopt_orphan_notes().await.unwrap(), 0);
    assert!(quick_notes_ids(&pool).await.is_empty());
}

#[tokio::test]
async fn deleting_a_session_moves_its_notes_to_quick_notes() {
    let (pool, sessions) = setup().await;
    let doomed = sessions.create("Old project".into(), None).await.unwrap();
    add_note(&pool, "n1", Some(&doomed.id.to_string())).await;

    assert!(sessions.delete(doomed.id).await.unwrap());

    let ids = quick_notes_ids(&pool).await;
    assert_eq!(ids.len(), 1);
    assert_eq!(session_of(&pool, "n1").await, Some(ids[0].clone()));
}

#[tokio::test]
async fn deleting_session_renames_conflicting_note_titles_in_quick_notes() {
    let (pool, sessions) = setup().await;
    let quick = sessions.create("Quick Notes".into(), None).await.unwrap();
    let doomed = sessions.create("Old project".into(), None).await.unwrap();
    add_note_titled(&pool, "q1", "Untitled", Some(&quick.id.to_string())).await;
    add_note_titled(&pool, "q2", "Untitled (2)", Some(&quick.id.to_string())).await;
    add_note_titled(&pool, "d1", "Untitled", Some(&doomed.id.to_string())).await;

    assert!(sessions.delete(doomed.id).await.unwrap());

    assert_eq!(session_of(&pool, "d1").await, Some(quick.id.to_string()));
    assert_eq!(title_of(&pool, "d1").await, "Untitled (3)");
    assert_eq!(title_of(&pool, "q1").await, "Untitled");
}

#[tokio::test]
async fn adopting_two_orphans_with_same_title_deduplicates_titles() {
    let (pool, sessions) = setup().await;
    add_note_titled(&pool, "o1", "Draft", None).await;
    add_note_titled(&pool, "o2", "Draft", None).await;

    assert_eq!(sessions.adopt_orphan_notes().await.unwrap(), 2);

    let mut titles = vec![title_of(&pool, "o1").await, title_of(&pool, "o2").await];
    titles.sort();
    assert_eq!(titles, vec!["Draft", "Draft (2)"]);
}

#[tokio::test]
async fn cannot_delete_quick_notes_session() {
    let (_pool, sessions) = setup().await;
    let quick = sessions.create("Quick Notes".into(), None).await.unwrap();
    let err = sessions.delete(quick.id).await;
    assert!(err.is_err());
}

async fn add_folder(pool: &SqlitePool, id: &str, name: &str, session_id: Option<&str>) {
    sqlx::query("INSERT INTO folders (id, name, session_id, created_at, updated_at) VALUES (?, ?, ?, 'then', 'then')")
        .bind(id)
        .bind(name)
        .bind(session_id)
        .execute(pool)
        .await
        .unwrap();
}

async fn put_in_folder(pool: &SqlitePool, note_id: &str, folder_id: &str) {
    sqlx::query("UPDATE notes SET folder_id = ? WHERE id = ?")
        .bind(folder_id)
        .bind(note_id)
        .execute(pool)
        .await
        .unwrap();
}

async fn folder_row(pool: &SqlitePool, folder_id: &str) -> (Option<String>, String) {
    sqlx::query_as("SELECT session_id, name FROM folders WHERE id = ?")
        .bind(folder_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

async fn folder_of(pool: &SqlitePool, note_id: &str) -> Option<String> {
    sqlx::query_scalar("SELECT folder_id FROM notes WHERE id = ?")
        .bind(note_id)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn deleting_a_session_moves_its_folders_with_their_notes() {
    let (pool, sessions) = setup().await;
    let quick = sessions.create("Quick Notes".into(), None).await.unwrap().id.to_string();
    let doomed = sessions.create("Old project".into(), None).await.unwrap();
    let doomed_id = doomed.id.to_string();
    add_folder(&pool, "f1", "Chapter 2", Some(&doomed_id)).await;
    add_note(&pool, "n1", Some(&doomed_id)).await;
    put_in_folder(&pool, "n1", "f1").await;

    sessions.delete(doomed.id).await.unwrap();

    assert_eq!(session_of(&pool, "n1").await, Some(quick.clone()));
    assert_eq!(folder_of(&pool, "n1").await, Some("f1".to_string()));
    assert_eq!(folder_row(&pool, "f1").await, (Some(quick), "Chapter 2".to_string()));
}

#[tokio::test]
async fn adopted_folder_names_do_not_clash_with_quick_notes_folders() {
    let (pool, sessions) = setup().await;
    let quick = sessions.create("Quick Notes".into(), None).await.unwrap().id.to_string();
    add_folder(&pool, "fq", "Chapter 2", Some(&quick)).await;
    let doomed = sessions.create("Old project".into(), None).await.unwrap();
    add_folder(&pool, "f1", "Chapter 2", Some(&doomed.id.to_string())).await;

    sessions.delete(doomed.id).await.unwrap();

    assert_eq!(folder_row(&pool, "f1").await, (Some(quick), "Chapter 2 (2)".to_string()));
}

#[tokio::test]
async fn startup_adopts_folders_left_without_a_session() {
    let (pool, sessions) = setup().await;
    let quick = sessions.create("Quick Notes".into(), None).await.unwrap().id.to_string();
    add_folder(&pool, "f1", "Stray", None).await;

    sessions.adopt_orphan_notes().await.unwrap();

    assert_eq!(folder_row(&pool, "f1").await.0, Some(quick));
}
