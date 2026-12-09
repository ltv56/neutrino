-- Lookup by content hash for import dedupe
CREATE INDEX IF NOT EXISTS idx_documents_doc_hash ON documents(doc_hash);
