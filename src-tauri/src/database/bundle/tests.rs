use super::*;
use crate::database::repositories::{NoteRepository, ReadingEventRepository};
use sqlx::{SqlitePool, sqlite::SqlitePoolOptions};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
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

fn pdfs() -> HashMap<String, PathBuf> {
    HashMap::from([("aaa".to_string(), PathBuf::from("D:/app/documents/new.pdf"))])
}

async fn import(pool: &SqlitePool, bundle: &Bundle, pdfs: &HashMap<String, PathBuf>, on: OnDifferent) -> MergeReport {
    let mut tx = pool.begin().await.unwrap();
    let report = merge(&mut tx, bundle, pdfs, on).await.unwrap();
    tx.commit().await.unwrap();
    report
}

async fn all(pool: &SqlitePool) -> Bundle {
    Bundle { exported_at: String::new(), ..read_bundle(pool, None, ALL).await.unwrap() }
}

/// What an import into an app with nothing in it does, through the bytes on disk.
fn written(bundle: &Bundle) -> Bundle {
    parse_bundle(&serde_json::to_vec_pretty(bundle).unwrap()).unwrap()
}

async fn text(pool: &SqlitePool, sql: &str) -> Vec<String> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string())).fetch_all(pool).await.unwrap()
}

#[tokio::test]
async fn an_empty_app_gets_everything_back() {
    let from = library().await;
    let before = all(&from).await;
    let to = empty().await;
    // the app that comes with migrations may hold sessions of its own
    let own = all(&to).await.sessions;

    let report = import(&to, &written(&before), &pdfs(), OnDifferent::Keep).await;

    let mut after = all(&to).await;
    after.sessions.retain(|s| !own.contains(s));
    let mut expected = before.clone();
    expected.sessions.retain(|s| !own.iter().any(|o| o.title == s.title));
    assert_eq!(after, expected);
    assert_eq!((report.new_papers, report.new_notes, report.new_highlights), (1, 2, 3));
    assert_eq!(text(&to, "SELECT file_path FROM documents").await, ["D:/app/documents/new.pdf"]);
    assert_eq!(sqlx::query_scalar::<_, i64>("SELECT resolved FROM note_links").fetch_one(&to).await.unwrap(), 1);
    assert_eq!(text(&to, "SELECT id FROM notes_fts WHERE notes_fts MATCH 'text'").await, [id(LINKED)]);
}

#[tokio::test]
async fn importing_twice_changes_nothing() {
    let bundle = all(&library().await).await;
    for on in [OnDifferent::Keep, OnDifferent::Both, OnDifferent::Replace] {
        let to = empty().await;
        import(&to, &bundle, &pdfs(), on).await;
        let once = all(&to).await;
        let report = import(&to, &bundle, &pdfs(), on).await;
        assert_eq!(all(&to).await, once);
        assert_eq!(report, MergeReport { same: 6, ..Default::default() });
    }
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

#[tokio::test]
async fn a_paper_is_known_by_its_content() {
    let bundle = all(&library().await).await;
    let to = empty().await;
    run(&to, &format!("INSERT INTO documents (id, title, file_path, content_type, created_at, updated_at, doc_hash)
                       VALUES ('{}', 'BERT renamed', 'x.pdf', 'pdf', '{AT}', '{AT}', 'aaa')", id(99))).await;

    let report = import(&to, &bundle, &HashMap::new(), OnDifferent::Keep).await;

    assert_eq!((report.new_papers, report.new_highlights), (0, 3));
    assert_eq!(text(&to, "SELECT DISTINCT document_id FROM reading_events").await, [id(99)]);
    let note = &text(&to, "SELECT content FROM notes WHERE title = 'Ghi chú'").await[0];
    assert!(note.contains(&format!("![[doc:BERT renamed#p3@{}]]", id(MARK))), "{note}");
}

#[tokio::test]
async fn a_missing_pdf_holds_its_highlights_until_it_is_there() {
    let bundle = all(&library().await).await;
    let to = empty().await;

    let first = import(&to, &bundle, &HashMap::new(), OnDifferent::Keep).await;
    assert_eq!(first.missing_papers, ["bert.pdf"]);
    assert_eq!((first.new_notes, first.new_highlights, first.waiting_highlights), (2, 0, 3));

    let second = import(&to, &bundle, &pdfs(), OnDifferent::Keep).await;
    assert_eq!((second.new_papers, second.new_highlights, second.new_notes), (1, 3, 0));
}

#[tokio::test]
async fn a_note_changed_here_is_only_touched_when_asked() {
    let bundle = all(&library().await).await;
    let sql = "SELECT title || ': ' || content FROM notes WHERE title LIKE '%Linked%' ORDER BY title";
    for (on, expected) in [
        (OnDifferent::Keep, vec!["Linked: mine"]),
        (OnDifferent::Both, vec!["Linked: mine", "Linked (imported): text"]),
        (OnDifferent::Replace, vec!["Linked: text"]),
    ] {
        let to = library().await;
        run(&to, &format!("UPDATE notes SET content = 'mine' WHERE id = '{}'", id(LINKED))).await;
        for round in 0..2 {
            let report = import(&to, &bundle, &pdfs(), on).await;
            assert_eq!(report.different_notes.len(), usize::from(round == 0 || on == OnDifferent::Keep), "{on:?} {round}");
            let mut found = text(&to, sql).await;
            found.sort_by_key(String::len);
            assert_eq!(found, expected, "{on:?} {round}");
        }
    }
}

#[tokio::test]
async fn a_comment_changed_here_is_only_touched_when_asked() {
    let bundle = all(&library().await).await;
    for (on, expected) in [
        (OnDifferent::Keep, "mine"),
        (OnDifferent::Both, "mine\n\nmy comment"),
        (OnDifferent::Replace, "my comment"),
    ] {
        let to = library().await;
        run(&to, &format!("UPDATE reading_events SET note = 'mine' WHERE id = '{}'", id(MARK))).await;
        for _ in 0..2 {
            let report = import(&to, &bundle, &pdfs(), on).await;
            assert!(report.different_highlights.iter().all(|title| title == "bert.pdf"));
            let sql = format!("SELECT note FROM reading_events WHERE id = '{}'", id(MARK));
            assert_eq!(text(&to, &sql).await, [expected], "{on:?}");
        }
    }
}

#[tokio::test]
async fn a_note_renamed_here_keeps_its_name() {
    let bundle = all(&library().await).await;
    let to = library().await;
    run(&to, &format!("UPDATE notes SET title = 'Renamed' WHERE id = '{}'", id(LINKED))).await;
    let report = import(&to, &bundle, &pdfs(), OnDifferent::Replace).await;
    assert!(report.different_notes.is_empty());
    assert_eq!(text(&to, "SELECT title FROM notes ORDER BY title").await, ["Ghi chú", "Renamed"]);
}

#[tokio::test]
async fn what_is_in_the_trash_stays_there() {
    let bundle = all(&library().await).await;
    let to = library().await;
    let pool = Arc::new(to.clone());
    NoteRepository::new(pool.clone()).delete(Uuid::from_bytes([LINKED; 16])).await.unwrap();
    ReadingEventRepository::new(pool.clone()).trash(Uuid::from_bytes([MARK; 16])).await.unwrap();
    let before = all(&to).await;

    let report = import(&to, &bundle, &pdfs(), OnDifferent::Replace).await;

    assert_eq!((report.in_trash, report.new_notes, report.new_highlights), (2, 0, 0));
    assert_eq!(all(&to).await.notes, before.notes);
    NoteRepository::new(pool).restore(Uuid::from_bytes([LINKED; 16])).await.unwrap();
}

#[tokio::test]
async fn a_taken_title_gets_a_number() {
    let bundle = all(&library().await).await;
    let to = empty().await;
    run(&to, &format!("INSERT INTO research_sessions (id, title, phase, created_at, updated_at) VALUES ('{}', 'Review', 'x', '{AT}', '{AT}');
                       INSERT INTO notes (id, session_id, title, content, created_at, updated_at) VALUES ('{}', '{}', 'Linked', 'another', '{AT}', '{AT}')", id(S), id(77), id(S))).await;
    import(&to, &bundle, &pdfs(), OnDifferent::Keep).await;
    let titles = text(&to, "SELECT title FROM notes WHERE title LIKE 'Linked%' ORDER BY title").await;
    assert_eq!(titles.len(), 2);
    assert_ne!(titles[0], titles[1]);
}

#[tokio::test]
async fn there_is_still_one_quick_notes_and_one_captures_folder() {
    let side = |session: u8, folder: u8, note: u8| {
        let (s, f, n) = (id(session), id(folder), id(note));
        format!("DELETE FROM research_sessions WHERE title = 'Quick Notes';
                 INSERT INTO research_sessions (id, title, phase, created_at, updated_at) VALUES ('{s}', 'Quick Notes', 'exploration', '{AT}', '{AT}');
                 INSERT INTO folders (id, name, session_id, created_at, updated_at) VALUES ('{f}', 'Captures', '{s}', '{AT}', '{AT}');
                 INSERT INTO notes (id, session_id, folder_id, title, content, created_at, updated_at) VALUES ('{n}', '{s}', '{f}', 'n{note}', '', '{AT}', '{AT}')")
    };
    let (from, to) = (empty().await, empty().await);
    run(&from, &side(3, 4, 5)).await;
    run(&to, &side(6, 7, 8)).await;
    import(&to, &all(&from).await, &HashMap::new(), OnDifferent::Keep).await;
    assert_eq!(text(&to, "SELECT id FROM research_sessions WHERE title = 'Quick Notes'").await, [id(6)]);
    assert_eq!(text(&to, "SELECT DISTINCT folder_id FROM notes").await, [id(7)]);
}

#[tokio::test]
async fn a_dry_run_leaves_no_trace() {
    let bundle = all(&library().await).await;
    let to = empty().await;
    let before = all(&to).await;
    let mut tx = to.begin().await.unwrap();
    assert_eq!(papers_not_here(&mut tx, &bundle).await.unwrap(), ["aaa"]);
    let report = merge(&mut tx, &bundle, &pdfs(), OnDifferent::Keep).await.unwrap();
    tx.rollback().await.unwrap();
    assert_eq!(report.new_notes, 2);
    assert_eq!(all(&to).await, before);
}

#[tokio::test]
async fn a_damaged_file_is_refused() {
    let good = all(&library().await).await;
    let refused = |change: &dyn Fn(&mut Bundle)| {
        let mut b = good.clone();
        change(&mut b);
        parse_bundle(&serde_json::to_vec(&b).unwrap()).unwrap_err()
    };
    assert!(refused(&|b| b.version = 2).contains("newer version"));
    assert!(refused(&|b| b.format = "x".into()).contains("isn't a Neutrino export"));
    assert!(refused(&|b| b.notes[0].id = "../x".into()).contains("bad id"));
    assert!(refused(&|b| b.notes[0].created_at = "yesterday".into()).contains("bad date"));
    assert!(refused(&|b| b.highlights[0].position_data = Some("{".into())).contains("cannot be read"));
    assert!(refused(&|b| b.highlights[0].page_number = 0).contains("bad page"));
    let outer = id(40);
    let loops = refused(&|b| b.folders.iter_mut().for_each(|f| f.parent_folder_id = Some(outer.clone())));
    assert!(loops.contains("inside itself"));
    assert!(parse_bundle(b"# notes").is_err());
    // a field added later must not stop an older app
    let mut later = serde_json::to_value(&good).unwrap();
    later["notes"][0]["rating"] = 5.into();
    assert_eq!(parse_bundle(&serde_json::to_vec(&later).unwrap()).unwrap(), good);
}
