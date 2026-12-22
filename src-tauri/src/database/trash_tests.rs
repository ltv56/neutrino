use super::repositories::{NoteLinkRepository, NoteRepository, SessionRepository};
use super::trash::{self, TrashConfig};
use chrono::{Duration, Utc};
use sqlx::sqlite::SqlitePoolOptions;
use sqlx::SqlitePool;
use std::sync::Arc;
use uuid::Uuid;

struct Env {
    pool: Arc<SqlitePool>,
    sessions: SessionRepository,
    notes: NoteRepository,
    links: NoteLinkRepository,
}

async fn env() -> Env {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    let pool = Arc::new(pool);
    Env {
        sessions: SessionRepository::new(pool.clone()),
        notes: NoteRepository::new(pool.clone()),
        links: NoteLinkRepository::new(pool.clone()),
        pool,
    }
}

async fn note(env: &Env, session: Uuid, title: &str, content: &str) -> Uuid {
    env.notes
        .create(Some(session), None, None, title.into(), content.into(), "concept".into())
        .await
        .unwrap()
        .id
}

async fn link(env: &Env, source: Uuid, text: &str) {
    env.links
        .sync_links_for_note(source, vec![(text.into(), "wikilink".into(), None)])
        .await
        .unwrap();
}

/// What the editor does: write the text, then rebuild the note's links.
async fn save(env: &Env, id: Uuid, title: &str, content: &str, links: &[&str]) {
    env.notes.update(id, title.into(), content.into()).await.unwrap();
    let parsed = links.iter().map(|l| (l.to_string(), "wikilink".into(), None)).collect();
    env.links.sync_links_for_note(id, parsed).await.unwrap();
}

async fn highlight_linked_to(env: &Env, note_id: Uuid) {
    sqlx::query("INSERT INTO documents (id, title, file_path, content_type, created_at, updated_at) VALUES ('d1', 'Doc', 'a.pdf', 'pdf', '', '')")
        .execute(&*env.pool)
        .await
        .unwrap();
    sqlx::query("INSERT INTO reading_events (id, document_id, event_type, page_number, linked_note_id) VALUES ('h1', 'd1', 'highlight', 1, ?)")
        .bind(note_id.to_string())
        .execute(&*env.pool)
        .await
        .unwrap();
}

async fn highlight_note(env: &Env) -> Option<String> {
    sqlx::query_scalar("SELECT linked_note_id FROM reading_events WHERE id = 'h1'")
        .fetch_one(&*env.pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn restore_brings_back_note_search_links_and_highlight() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let target = note(&env, s, "Target", "zebrafish body").await;
    let other = note(&env, s, "Other", "plain").await;
    let source = note(&env, s, "Source", "[[Target]]").await;
    link(&env, source, "Target").await;
    link(&env, target, "Other").await;
    highlight_linked_to(&env, target).await;
    let before = env.notes.find_by_id(target).await.unwrap().unwrap();

    assert!(env.notes.delete(target).await.unwrap());
    assert!(env.notes.find_by_id(target).await.unwrap().is_none());
    assert!(env.notes.search_titles("Targ", 10).await.unwrap().is_empty());
    assert_eq!(highlight_note(&env).await, None);

    env.notes.restore(target).await.unwrap();

    let after = env.notes.find_by_id(target).await.unwrap().unwrap();
    assert_eq!(after.content, before.content);
    assert_eq!(after.created_at, before.created_at);
    assert_eq!(after.updated_at, before.updated_at);
    assert_eq!(env.notes.search_titles("Targ", 10).await.unwrap().len(), 1);
    let links = env.links.get_backlinks(target).await.unwrap();
    assert_eq!(links.incoming.len(), 1);
    assert_eq!(links.incoming[0].link.source_note_id, source);
    assert_eq!(links.outgoing.len(), 1);
    assert_eq!(links.outgoing[0].link.target_note_id, Some(other));
    assert_eq!(highlight_note(&env).await, Some(target.to_string()));
}

#[tokio::test]
async fn restore_does_not_duplicate_a_link_the_source_saved_again() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let target = note(&env, s, "Target", "body").await;
    let source = note(&env, s, "Source", "[[Target]]").await;
    link(&env, source, "Target").await;

    env.notes.delete(target).await.unwrap();
    save(&env, source, "Source", "[[Target]] edited", &["Target"]).await;
    env.notes.restore(target).await.unwrap();

    let links = env.links.get_backlinks(target).await.unwrap();
    assert_eq!(links.incoming.len(), 1);
}

#[tokio::test]
async fn links_between_two_deleted_notes_return_in_either_order() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let b = note(&env, s, "B", "body").await;
    let a = note(&env, s, "A", "[[B]]").await;
    link(&env, a, "B").await;

    env.notes.delete(a).await.unwrap();
    env.notes.delete(b).await.unwrap();
    env.notes.restore(a).await.unwrap();
    env.notes.restore(b).await.unwrap();

    let links = env.links.get_backlinks(b).await.unwrap();
    assert_eq!(links.incoming.len(), 1);
    assert_eq!(links.incoming[0].link.source_note_id, a);
}

#[tokio::test]
async fn restore_renames_when_the_title_was_taken() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let old = note(&env, s, "Idea", "old").await;
    env.notes.delete(old).await.unwrap();
    note(&env, s, "Idea", "new").await;

    env.notes.restore(old).await.unwrap();

    assert_eq!(env.notes.find_by_id(old).await.unwrap().unwrap().title, "Idea (2)");
}

#[tokio::test]
async fn restore_after_the_session_was_deleted_moves_to_quick_notes() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let id = note(&env, s, "Idea", "body").await;
    env.notes.delete(id).await.unwrap();
    env.sessions.delete(s).await.unwrap();

    env.notes.restore(id).await.unwrap();

    let restored = env.notes.find_by_id(id).await.unwrap().unwrap();
    let sessions = env.sessions.find_all().await.unwrap();
    let session = sessions.iter().find(|s| Some(s.id) == restored.session_id).unwrap();
    assert_eq!(session.title, "Quick Notes");
}

#[tokio::test]
async fn restore_of_an_unknown_or_already_restored_note_fails() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let id = note(&env, s, "Idea", "body").await;

    assert!(env.notes.restore(Uuid::new_v4()).await.is_err());
    env.notes.delete(id).await.unwrap();
    env.notes.restore(id).await.unwrap();
    assert!(env.notes.restore(id).await.is_err());
}

#[tokio::test]
async fn restore_skips_a_link_the_source_has_removed() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let target = note(&env, s, "Target", "body").await;
    let source = note(&env, s, "Source", "[[Target]]").await;
    link(&env, source, "Target").await;

    env.notes.delete(target).await.unwrap();
    save(&env, source, "Source", "no link", &[]).await;
    env.notes.restore(target).await.unwrap();

    assert!(env.links.get_backlinks(target).await.unwrap().incoming.is_empty());
}

#[tokio::test]
async fn restore_takes_back_a_link_that_moved_to_a_namesake() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let target = note(&env, s, "Target", "body").await;
    let source = note(&env, s, "Source", "[[Target]]").await;
    link(&env, source, "Target").await;

    env.notes.delete(target).await.unwrap();
    let other = env.sessions.create("Elsewhere".into(), None).await.unwrap().id;
    note(&env, other, "Target", "namesake").await;
    save(&env, source, "Source", "[[Target]] edited", &["Target"]).await;
    env.notes.restore(target).await.unwrap();

    let outgoing = env.links.get_backlinks(source).await.unwrap().outgoing;
    assert_eq!(outgoing.len(), 1);
    assert_eq!(outgoing[0].link.target_note_id, Some(target));
}

#[tokio::test]
async fn trash_lists_newest_first_with_the_session_name() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let gone = env.sessions.create("Gone".into(), None).await.unwrap().id;
    let first = note(&env, s, "First", "body").await;
    let second = note(&env, gone, "Second", "body").await;
    env.notes.delete(first).await.unwrap();
    env.notes.delete(second).await.unwrap();
    env.sessions.delete(gone).await.unwrap();

    let items = env.notes.list_trash().await.unwrap();

    let rows: Vec<_> = items.iter().map(|i| (i.title.as_str(), i.session_title.as_deref())).collect();
    assert_eq!(rows, [("Second", None), ("First", Some("Research"))]);
}

#[tokio::test]
async fn a_broken_payload_does_not_hide_the_rest_of_the_trash() {
    let env = env().await;
    sqlx::query("INSERT INTO trash (id, kind, title, payload, deleted_at) VALUES ('x', 'note', 'Broken', 'not json', '2026-01-01T00:00:00+00:00')")
        .execute(&*env.pool)
        .await
        .unwrap();

    let items = env.notes.list_trash().await.unwrap();

    assert_eq!(items.len(), 1);
    assert_eq!(items[0].session_title, None);
}

#[tokio::test]
async fn delete_forever_and_empty_trash_remove_for_good() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let a = note(&env, s, "A", "body").await;
    let b = note(&env, s, "B", "body").await;
    let kept = note(&env, s, "Kept", "body").await;
    env.notes.delete(a).await.unwrap();
    env.notes.delete(b).await.unwrap();

    assert!(env.notes.delete_forever(a).await.unwrap());
    assert!(!env.notes.delete_forever(a).await.unwrap());
    assert!(env.notes.restore(a).await.is_err());
    assert_eq!(env.notes.empty_trash().await.unwrap(), 1);
    assert!(env.notes.list_trash().await.unwrap().is_empty());
    assert!(env.notes.find_by_id(kept).await.unwrap().is_some());
}

#[tokio::test]
async fn purge_removes_only_what_is_past_the_limit() {
    let env = env().await;
    let now = Utc::now();
    for (id, age) in [("fresh", Duration::days(29)), ("old", Duration::days(30) + Duration::minutes(1))] {
        sqlx::query("INSERT INTO trash (id, kind, title, payload, deleted_at) VALUES (?1, 'note', ?1, '{}', ?2)")
            .bind(id)
            .bind((now - age).to_rfc3339())
            .execute(&*env.pool)
            .await
            .unwrap();
    }

    assert_eq!(env.notes.purge_expired(now, None).await.unwrap(), 0);
    assert_eq!(env.notes.purge_expired(now, Some(30)).await.unwrap(), 1);
    assert_eq!(env.notes.list_trash().await.unwrap()[0].title, "fresh");
}

#[test]
fn trash_settings_default_to_30_days_and_never_purge_when_unreadable() {
    let dir = std::env::temp_dir().join(format!("neutrino-trash-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();

    assert_eq!(trash::load_config(&dir).auto_empty_days, Some(30));
    trash::save_config(&dir, &TrashConfig { auto_empty_days: None }).unwrap();
    assert_eq!(trash::load_config(&dir).auto_empty_days, None);
    trash::save_config(&dir, &TrashConfig { auto_empty_days: Some(7) }).unwrap();
    assert_eq!(trash::load_config(&dir).auto_empty_days, Some(7));
    trash::save_config(&dir, &TrashConfig { auto_empty_days: Some(0) }).unwrap();
    assert_eq!(trash::load_config(&dir).auto_empty_days, None);
    std::fs::write(dir.join("trash.json"), "{").unwrap();
    assert_eq!(trash::load_config(&dir).auto_empty_days, None);

    std::fs::remove_dir_all(&dir).unwrap();
}
