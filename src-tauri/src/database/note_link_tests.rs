use super::repositories::{NoteLinkRepository, NoteRepository, SessionRepository};
use sqlx::sqlite::SqlitePoolOptions;
use std::sync::Arc;

#[tokio::test]
async fn creating_target_note_resolves_existing_unresolved_links() {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    let pool = Arc::new(pool);

    let sessions = SessionRepository::new(pool.clone());
    let s = sessions.create("Research".into(), None).await.unwrap();
    let notes = NoteRepository::new(pool.clone());
    let links = NoteLinkRepository::new(pool.clone());

    let source = notes
        .create(Some(s.id), None, None, "Overview".into(), "See [[Target Note]]".into(), "concept".into())
        .await
        .unwrap();

    links
        .sync_links_for_note(source.id, vec![("Target Note".into(), "wikilink".into(), None)])
        .await
        .unwrap();

    // Target does not exist yet, so link is unresolved.
    let before = links.get_backlinks(source.id).await.unwrap();
    assert_eq!(before.outgoing.len(), 1);
    assert!(!before.outgoing[0].link.resolved);

    // Now create the target note: unresolved links with matching title must auto-connect.
    let target = notes
        .create(Some(s.id), None, None, "Target Note".into(), "Body".into(), "concept".into())
        .await
        .unwrap();

    let target_backlinks = links.get_backlinks(target.id).await.unwrap();
    assert_eq!(target_backlinks.incoming.len(), 1);
    assert_eq!(target_backlinks.incoming[0].link.source_note_id, source.id);
    assert!(target_backlinks.incoming[0].link.resolved);
}
