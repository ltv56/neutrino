-- What each paper cites, to find the other papers that cite the same work.
-- NULL: not read yet.
ALTER TABLE documents ADD COLUMN reference_count INTEGER;

CREATE TABLE paper_references (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (document_id, position)
);

-- What a reference is known by: DOI, arXiv id, title, or volume and page. One may have several.
CREATE TABLE reference_keys (
    key TEXT NOT NULL,
    document_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (key, document_id, position),
    FOREIGN KEY (document_id, position) REFERENCES paper_references(document_id, position) ON DELETE CASCADE
) WITHOUT ROWID;

CREATE INDEX idx_reference_keys_place ON reference_keys(document_id, position);
