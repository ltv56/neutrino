-- Porter stems stored words ("experiments" -> "experi"), so prefix queries for partial words
-- ("experimen"*) found nothing. Rebuild without stemming and fold accents (định -> đinh).
-- Triggers on notes/documents refer to these tables by name and keep working.
DROP TABLE IF EXISTS notes_fts;
CREATE VIRTUAL TABLE notes_fts USING fts5(
    id UNINDEXED,
    title,
    content,
    tags,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO notes_fts(id, title, content, tags)
SELECT id, title, content, COALESCE(tags, '') FROM notes;

DROP TABLE IF EXISTS documents_fts;
CREATE VIRTUAL TABLE documents_fts USING fts5(
    id UNINDEXED,
    title,
    metadata,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO documents_fts(id, title, metadata)
SELECT id, title, COALESCE(metadata, '') FROM documents;

DROP TABLE IF EXISTS document_pages_fts;
CREATE VIRTUAL TABLE document_pages_fts USING fts5(
    document_id UNINDEXED,
    page_number UNINDEXED,
    text,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO document_pages_fts(document_id, page_number, text)
SELECT document_id, page_number, text FROM document_pages;
