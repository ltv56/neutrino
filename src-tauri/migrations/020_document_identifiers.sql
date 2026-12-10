-- Normalized paper identifiers extracted from the first pages' text (lowercase DOI, versionless arXiv ID).
ALTER TABLE documents ADD COLUMN doi TEXT;
ALTER TABLE documents ADD COLUMN arxiv_id TEXT;

CREATE INDEX IF NOT EXISTS idx_documents_doi ON documents(doi) WHERE doi IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_documents_arxiv_id ON documents(arxiv_id) WHERE arxiv_id IS NOT NULL;
