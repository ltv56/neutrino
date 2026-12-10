-- W3C-style text anchor JSON + document content hash captured when the highlight was anchored.
ALTER TABLE reading_events ADD COLUMN anchor_json TEXT;
ALTER TABLE reading_events ADD COLUMN doc_hash TEXT;
