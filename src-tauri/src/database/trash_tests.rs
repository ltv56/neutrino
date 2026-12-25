use super::repositories::{
    DocumentPageRepository, DocumentRepository, DocumentScope, NoteLinkRepository, NoteRepository, PageText, ReadingEventRepository, Removal, SessionDocumentRepository, SessionRepository,
    TrashRepository,
};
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
    highlights: ReadingEventRepository,
    trash: TrashRepository,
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
        highlights: ReadingEventRepository::new(pool.clone()),
        trash: TrashRepository::new(pool.clone()),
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

    let items = env.trash.list().await.unwrap();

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

    let items = env.trash.list().await.unwrap();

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

    assert_eq!(env.trash.delete_forever(a).await.unwrap().items, 1);
    assert_eq!(env.trash.delete_forever(a).await.unwrap().items, 0);
    assert!(env.notes.restore(a).await.is_err());
    assert_eq!(env.trash.empty().await.unwrap().items, 1);
    assert!(env.trash.list().await.unwrap().is_empty());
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

    assert_eq!(env.trash.purge_expired(now, None).await.unwrap().items, 0);
    assert_eq!(env.trash.purge_expired(now, Some(30)).await.unwrap().items, 1);
    assert_eq!(env.trash.list().await.unwrap()[0].title, "fresh");
}

async fn document(env: &Env) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO documents (id, title, file_path, content_type, created_at, updated_at) VALUES (?, 'Paper', 'p.pdf', 'pdf', '', '')")
        .bind(id.to_string())
        .execute(&*env.pool)
        .await
        .unwrap();
    id
}

async fn highlight(env: &Env, doc: Uuid, session: Option<Uuid>, comment: Option<&str>) -> Uuid {
    let id = env
        .highlights
        .create(doc, "highlight".into(), 3, Some("{}".into()), Some("quoted\n  words".into()), None, None, session)
        .await
        .unwrap()
        .id;
    if let Some(comment) = comment {
        env.highlights.update_note(id, comment.into()).await.unwrap();
    }
    id
}

async fn row(env: &Env, id: Uuid) -> Option<(Option<String>, Option<String>, Option<String>, Option<String>, Option<String>, String)> {
    sqlx::query_as("SELECT note, linked_note_id, session_id, anchor_json, doc_hash, created_at FROM reading_events WHERE id = ?")
        .bind(id.to_string())
        .fetch_optional(&*env.pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn only_a_highlight_with_a_comment_or_link_goes_to_the_trash() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let doc = document(&env).await;
    let plain = highlight(&env, doc, Some(s), None).await;
    let blank = highlight(&env, doc, Some(s), Some("  ")).await;
    let commented = highlight(&env, doc, Some(s), Some("why")).await;
    let linked = highlight(&env, doc, Some(s), None).await;
    let n = note(&env, s, "N", "body").await;
    env.highlights.link_to_note(linked, n).await.unwrap();

    assert_eq!(env.highlights.trash(plain).await.unwrap(), Removal::Deleted);
    assert_eq!(env.highlights.trash(blank).await.unwrap(), Removal::Deleted);
    assert_eq!(env.highlights.trash(commented).await.unwrap(), Removal::Trashed);
    assert_eq!(env.highlights.trash(linked).await.unwrap(), Removal::Trashed);
    assert_eq!(env.highlights.trash(linked).await.unwrap(), Removal::Missing);

    assert!(row(&env, commented).await.is_none());
    let items = env.trash.list().await.unwrap();
    assert_eq!(items.len(), 2);
    let item = items.iter().find(|i| i.id == commented.to_string()).unwrap();
    assert_eq!(item.kind, "highlight");
    assert_eq!(item.title, "quoted words");
    assert_eq!(item.session_title.as_deref(), Some("Research"));
    assert_eq!(item.document_id, Some(doc.to_string()));
    assert_eq!(item.document_title.as_deref(), Some("Paper"));
    assert_eq!(item.page, Some(3));
}

#[tokio::test]
async fn restoring_a_highlight_brings_back_every_column() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let doc = document(&env).await;
    let n = note(&env, s, "N", "body").await;
    let id = highlight(&env, doc, Some(s), Some("why")).await;
    env.highlights.link_to_note(id, n).await.unwrap();
    sqlx::query("UPDATE reading_events SET anchor_json = '{\"a\":1}', doc_hash = 'abc' WHERE id = ?")
        .bind(id.to_string())
        .execute(&*env.pool)
        .await
        .unwrap();
    let before = row(&env, id).await;

    env.highlights.trash(id).await.unwrap();
    let restored = env.highlights.restore(id).await.unwrap();

    assert_eq!(restored.id, id);
    assert_eq!(restored.linked_note_id, Some(n));
    assert_eq!(row(&env, id).await, before);
    assert!(env.trash.list().await.unwrap().is_empty());
    assert!(env.highlights.restore(id).await.is_err());
}

#[tokio::test]
async fn restoring_a_highlight_drops_a_session_and_note_that_are_gone() {
    let env = env().await;
    let s = env.sessions.create("Gone".into(), None).await.unwrap().id;
    let doc = document(&env).await;
    let n = note(&env, s, "N", "body").await;
    let id = highlight(&env, doc, Some(s), Some("why")).await;
    env.highlights.link_to_note(id, n).await.unwrap();
    env.highlights.trash(id).await.unwrap();
    env.notes.delete(n).await.unwrap();
    env.trash.delete_forever(n).await.unwrap();
    env.sessions.delete(s).await.unwrap();

    env.highlights.restore(id).await.unwrap();

    let (_, linked, session, ..) = row(&env, id).await.unwrap();
    assert_eq!((linked, session), (None, None));
}

#[tokio::test]
async fn a_link_survives_when_the_highlight_returns_before_its_trashed_note() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let doc = document(&env).await;
    let n = note(&env, s, "N", "body").await;
    let id = highlight(&env, doc, Some(s), None).await;
    env.highlights.link_to_note(id, n).await.unwrap();
    env.highlights.trash(id).await.unwrap();
    env.notes.delete(n).await.unwrap();

    env.highlights.restore(id).await.unwrap();
    env.notes.restore(n).await.unwrap();

    assert_eq!(row(&env, id).await.unwrap().1, Some(n.to_string()));
}

#[tokio::test]
async fn a_link_survives_when_the_note_returns_before_its_trashed_highlight() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let doc = document(&env).await;
    let n = note(&env, s, "N", "body").await;
    let id = highlight(&env, doc, Some(s), Some("why")).await;
    env.highlights.link_to_note(id, n).await.unwrap();
    env.notes.delete(n).await.unwrap();
    env.highlights.trash(id).await.unwrap();

    env.notes.restore(n).await.unwrap();
    env.highlights.restore(id).await.unwrap();

    assert_eq!(row(&env, id).await.unwrap().1, Some(n.to_string()));
}

#[tokio::test]
async fn deleting_a_document_drops_its_trashed_highlights() {
    let env = env().await;
    let doc = document(&env).await;
    let id = highlight(&env, doc, None, Some("why")).await;
    env.highlights.trash(id).await.unwrap();
    let other = document(&env).await;
    let kept = highlight(&env, other, None, Some("why")).await;
    env.highlights.trash(kept).await.unwrap();

    assert!(DocumentRepository::new(env.pool.clone()).trash(doc).await.unwrap());
    env.trash.delete_forever(doc).await.unwrap();

    assert!(env.highlights.restore(id).await.is_err());
    assert_eq!(env.trash.list().await.unwrap().len(), 1);
    assert_eq!(env.trash.empty().await.unwrap().items, 1);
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

async fn paper(env: &Env, title: &str, session: Uuid) -> Uuid {
    let docs = DocumentRepository::new(env.pool.clone());
    let id = docs
        .create_with_metadata(title.into(), format!("{title}.pdf"), "pdf".into(), None)
        .await
        .unwrap()
        .id;
    docs.set_doc_hash(id, title).await.unwrap();
    SessionDocumentRepository::new(env.pool.clone()).ensure_in_session(session, id).await.unwrap();
    DocumentPageRepository::new(env.pool.clone())
        .replace_pages(id, vec![PageText { page_number: 1, text: format!("{title} quokka"), items_json: None }])
        .await
        .unwrap();
    id
}

async fn visible(env: &Env, session: Uuid, title: &str) -> [usize; 5] {
    let docs = DocumentRepository::new(env.pool.clone());
    [
        docs.find_all().await.unwrap().len(),
        docs.search(title).await.unwrap().len(),
        DocumentPageRepository::new(env.pool.clone()).search("quokka", DocumentScope::default(), 10).await.unwrap().len(),
        SessionDocumentRepository::new(env.pool.clone()).find_documents_by_session(session).await.unwrap().len(),
        env.links.search_targets(title, Some(session)).await.unwrap().len(),
    ]
}

#[tokio::test]
async fn a_trashed_document_is_hidden_and_returns_with_everything() {
    let env = env().await;
    let docs = DocumentRepository::new(env.pool.clone());
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let doc = paper(&env, "Paper", s).await;
    let n = note(&env, s, "N", "[[Paper]]").await;
    link(&env, n, "Paper").await;
    let h = highlight(&env, doc, Some(s), Some("why")).await;
    env.highlights.link_to_note(h, n).await.unwrap();
    let before = row(&env, h).await;

    assert!(docs.trash(doc).await.unwrap());
    assert!(!docs.trash(doc).await.unwrap());

    assert_eq!(visible(&env, s, "Paper").await, [0; 5]);
    assert!(docs.find_by_id(doc).await.unwrap().is_none());
    assert!(docs.find_by_hash("Paper").await.unwrap().is_none());
    assert_eq!(docs.find_trashed_by_hash("Paper").await.unwrap(), Some((doc, "Paper".into())));
    assert!(env.links.get_backlinks(n).await.unwrap().outgoing.is_empty());
    assert!(env.highlights.get_by_linked_note(n).await.unwrap().is_empty());
    let items = env.trash.list().await.unwrap();
    assert_eq!((items[0].kind.as_str(), items[0].title.as_str()), ("document", "Paper"));

    docs.restore(doc).await.unwrap();

    assert_eq!(visible(&env, s, "Paper").await, [1; 5]);
    assert_eq!(row(&env, h).await, before);
    assert_eq!(env.links.get_backlinks(n).await.unwrap().outgoing[0].link.target_document_id, Some(doc));
    assert!(env.trash.list().await.unwrap().is_empty());
    assert!(docs.restore(doc).await.is_err());
}

#[tokio::test]
async fn restoring_a_document_resolves_a_link_saved_while_it_was_trashed() {
    let env = env().await;
    let docs = DocumentRepository::new(env.pool.clone());
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let doc = paper(&env, "Paper", s).await;
    let n = note(&env, s, "N", "body").await;

    docs.trash(doc).await.unwrap();
    save(&env, n, "N", "[[Paper]]", &["Paper"]).await;
    docs.restore(doc).await.unwrap();

    assert_eq!(env.links.get_backlinks(n).await.unwrap().outgoing[0].link.target_document_id, Some(doc));
}

#[tokio::test]
async fn a_highlight_of_a_trashed_document_waits_for_the_document() {
    let env = env().await;
    let docs = DocumentRepository::new(env.pool.clone());
    let doc = document(&env).await;
    let h = highlight(&env, doc, None, Some("why")).await;
    env.highlights.trash(h).await.unwrap();
    docs.trash(doc).await.unwrap();

    let err = env.highlights.restore(h).await.unwrap_err().to_string();
    assert!(err.contains("Restore the document first"), "{err}");

    docs.restore(doc).await.unwrap();
    env.highlights.restore(h).await.unwrap();
}

async fn trashed_with_highlight(env: &Env, title: &str, session: Uuid) -> Uuid {
    let doc = paper(env, title, session).await;
    let h = highlight(env, doc, None, Some("why")).await;
    env.highlights.trash(h).await.unwrap();
    DocumentRepository::new(env.pool.clone()).trash(doc).await.unwrap();
    doc
}

async fn count(env: &Env, table: &'static str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}")))
        .fetch_one(&*env.pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn removing_a_trashed_document_for_good_returns_its_file() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let kept = paper(&env, "Kept", s).await;
    let a = trashed_with_highlight(&env, "A", s).await;
    trashed_with_highlight(&env, "B", s).await;

    let gone = env.trash.delete_forever(a).await.unwrap();
    assert_eq!(gone.files, ["A.pdf"]);
    assert!(gone.items > 0);
    assert_eq!(env.trash.delete_forever(a).await.unwrap().items, 0);

    assert_eq!(env.trash.empty().await.unwrap().files, ["B.pdf"]);
    assert_eq!((count(&env, "documents").await, count(&env, "trash").await), (1, 0));
    assert_eq!((count(&env, "session_documents").await, count(&env, "document_pages").await), (1, 1));
    assert!(DocumentRepository::new(env.pool.clone()).find_by_id(kept).await.unwrap().is_some());
}

#[tokio::test]
async fn purging_keeps_a_file_another_document_uses() {
    let env = env().await;
    let docs = DocumentRepository::new(env.pool.clone());
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let old = trashed_with_highlight(&env, "A", s).await;
    // imported as new after the stored file went missing, so it took the same path
    docs.create_with_metadata("A".into(), "A.pdf".into(), "pdf".into(), None).await.unwrap();

    let gone = env.trash.delete_forever(old).await.unwrap();

    assert!(gone.files.is_empty());
    assert_eq!(count(&env, "documents").await, 1);
}

#[tokio::test]
async fn auto_empty_removes_an_expired_document_and_its_file() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let old = trashed_with_highlight(&env, "Old", s).await;
    trashed_with_highlight(&env, "Fresh", s).await;
    sqlx::query("UPDATE trash SET deleted_at = '2026-01-01T00:00:00+00:00' WHERE id = ?")
        .bind(old.to_string())
        .execute(&*env.pool)
        .await
        .unwrap();

    let gone = env.trash.purge_expired(Utc::now(), Some(30)).await.unwrap();

    assert_eq!(gone.files, ["Old.pdf"]);
    assert_eq!((count(&env, "documents").await, count(&env, "trash").await), (1, 2));
}

#[tokio::test]
async fn a_captured_figure_is_called_a_figure_in_the_trash() {
    let env = env().await;
    let s = env.sessions.create("Research".into(), None).await.unwrap().id;
    let doc = document(&env).await;
    let n = note(&env, s, "N", "body").await;
    let area = r#"{"area":{"x":1,"y":2,"width":30,"height":40}}"#;
    for position in [area, "{}"] {
        let id = env
            .highlights
            .create(doc, "highlight".into(), 3, Some(position.into()), None, None, None, Some(s))
            .await
            .unwrap()
            .id;
        env.highlights.link_to_note(id, n).await.unwrap();
        assert_eq!(env.highlights.trash(id).await.unwrap(), Removal::Trashed);
    }

    let mut titles: Vec<_> = env.trash.list().await.unwrap().into_iter().map(|i| i.title).collect();
    titles.sort();
    assert_eq!(titles, ["Figure", "Highlight"]);
}

#[tokio::test]
async fn a_highlight_changes_color_and_keeps_the_rest() {
    let env = env().await;
    let doc = document(&env).await;
    let id = highlight(&env, doc, None, Some("why")).await;
    env.highlights.update_color(id, "#00bfff").await.unwrap();
    env.highlights.update_color(id, "#ff69b4").await.unwrap();
    let changed = env.highlights.find_highlight(id).await.unwrap().unwrap();
    assert_eq!(changed.metadata.as_deref(), Some(r##"{"color":"#ff69b4"}"##));
    assert_eq!(changed.note.as_deref(), Some("why"));
}

#[tokio::test]
async fn a_comment_anchor_has_no_color_to_change() {
    let env = env().await;
    let doc = document(&env).await;
    let anchor = env
        .highlights
        .create(doc, "highlight".into(), 1, Some("{}".into()), None, None, Some(r#"{"kind":"comment"}"#.into()), None)
        .await
        .unwrap()
        .id;
    assert!(env.highlights.update_color(anchor, "#00bfff").await.is_err());
    assert!(env.highlights.update_color(Uuid::new_v4(), "#00bfff").await.is_err());
}
