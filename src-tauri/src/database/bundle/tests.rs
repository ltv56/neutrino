use super::*;
use sqlx::{SqlitePool, sqlite::SqlitePoolOptions};
use uuid::Uuid;

const ALL: Parts = Parts { notes: true, highlights: true, papers: true };
const AT: &str = "2026-12-01T10:00:00+00:00";

fn id(n: u8) -> String {
    Uuid::from_bytes([n; 16]).to_string()
}
const S: u8 = 1;
const OTHER: u8 = 2;
const PAPER: u8 = 10;
const NOTE: u8 = 20;
const LINKED: u8 = 21;
const MARK: u8 = 30;

async fn empty() -> SqlitePool {
    let pool = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    sqlx::query("PRAGMA foreign_keys = ON").execute(&pool).await.unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();
    pool
}

async fn run(pool: &SqlitePool, sql: &str) {
    sqlx::raw_sql(sqlx::AssertSqlSafe(sql.to_string())).execute(pool).await.unwrap();
}

/// Two sessions sharing a paper, nested folders, linked notes, and a mark of each session and of none.
async fn library() -> SqlitePool {
    let pool = empty().await;
    let (s, other, paper, note, linked, mark) = (id(S), id(OTHER), id(PAPER), id(NOTE), id(LINKED), id(MARK));
    let (outer, inner, mark2, mark3, link) = (id(40), id(41), id(31), id(32), id(50));
    run(&pool, &format!(
        "INSERT INTO research_sessions VALUES ('{s}', 'Review', 'Read ten', 'deep_dive', '{{\"tabs\":1}}', '{AT}', '{AT}'),
                                              ('{other}', 'Thesis', NULL, 'exploration', NULL, '{AT}', '{AT}');
         INSERT INTO folders (id, name, parent_folder_id, session_id, created_at, updated_at)
             VALUES ('{outer}', 'Methods', NULL, '{s}', '{AT}', '{AT}'), ('{inner}', 'Old', '{outer}', '{s}', '2026-11-01T10:00:00+00:00', '{AT}');
         INSERT INTO documents (id, title, file_path, content_type, metadata, reading_progress, created_at, updated_at, doc_hash, doi)
             VALUES ('{paper}', 'bert.pdf', 'C:/Users/someone/bert.pdf', 'pdf', '{{\"page_count\":16}}', 4, '{AT}', '{AT}', 'aaa', '10.1/x');
         INSERT INTO session_documents VALUES ('{s}', '{paper}', '{AT}', 'core'), ('{other}', '{paper}', '{AT}', NULL);
         INSERT INTO notes (id, session_id, document_id, folder_id, title, content, note_type, position, tags, created_at, updated_at, capture_source, sorted_at)
             VALUES ('{note}', '{s}', '{paper}', '{inner}', 'Ghi chú', 'See ![[doc:bert.pdf#p3@{mark}]] and [[Linked]]', 'insight', NULL, '[\"a\"]', '{AT}', '{AT}', 'chrome', '{AT}'),
                    ('{linked}', '{s}', NULL, NULL, 'Linked', 'text', 'concept', NULL, NULL, '{AT}', '{AT}', NULL, NULL);
         INSERT INTO note_links (id, source_note_id, target_note_id, link_type, link_text, resolved, created_at, updated_at)
             VALUES ('{link}', '{note}', '{linked}', 'reference', 'Linked', 1, '{AT}', '{AT}');
         INSERT INTO reading_events (id, document_id, event_type, page_number, position_data, content, note, metadata, created_at, updated_at, linked_note_id, session_id, anchor_json, doc_hash)
             VALUES ('{mark}', '{paper}', 'highlight', 3, '{{\"rects\":[{{\"x\":1.5}}]}}', 'words', 'my comment', '{{\"color\":\"#facc15\"}}', '{AT}', '2026-12-01 10:00:00', '{note}', '{s}', '{{\"exact\":\"words\"}}', 'aaa'),
                    ('{mark2}', '{paper}', 'highlight', 4, NULL, 'of the thesis', NULL, NULL, '{AT}', '{AT}', NULL, '{other}', NULL, 'aaa'),
                    ('{mark3}', '{paper}', 'highlight', 5, NULL, 'of nobody', NULL, NULL, '{AT}', '{AT}', NULL, NULL, NULL, 'aaa');"
    )).await;
    pool
}

#[tokio::test]
async fn an_export_of_a_session_leaves_the_others_out() {
    let pool = library().await;
    let b = read_bundle(&pool, Some(&id(S)), ALL).await.unwrap();
    assert_eq!(b.sessions.len(), 1);
    assert_eq!(b.session_papers.len(), 1);
    let marks: Vec<_> = b.highlights.iter().filter_map(|h| h.content.as_deref()).collect();
    assert_eq!(marks, ["words", "of nobody"]);
    let json = serde_json::to_string(&b).unwrap();
    assert!(!json.contains("Thesis") && !json.contains("someone") && !json.contains("tabs"));
}

#[tokio::test]
async fn what_is_not_ticked_is_not_written() {
    let pool = library().await;
    let only_notes = read_bundle(&pool, None, Parts { notes: true, highlights: false, papers: false }).await.unwrap();
    assert!(only_notes.highlights.is_empty() && only_notes.papers.is_empty() && !only_notes.notes.is_empty());
    let only_marks = read_bundle(&pool, None, Parts { notes: false, highlights: true, papers: false }).await.unwrap();
    assert!(only_marks.notes.is_empty() && only_marks.note_links.is_empty() && only_marks.papers.len() == 1);
}
