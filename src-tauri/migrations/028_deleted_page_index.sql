-- The search index has no foreign key, so the text of a deleted document stayed in it.
-- A trashed document keeps its row, and with it its text.
-- A later migration that rebuilds `documents` must create this trigger again.
CREATE TRIGGER documents_pages_fts_delete AFTER DELETE ON documents
BEGIN
    DELETE FROM document_pages_fts WHERE document_id = old.id;
END;

DELETE FROM document_pages_fts WHERE document_id NOT IN (SELECT id FROM documents);
