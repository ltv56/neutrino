-- Highlights remember the research session they were created in
ALTER TABLE reading_events ADD COLUMN session_id TEXT REFERENCES research_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_reading_events_doc_session ON reading_events(document_id, session_id);
