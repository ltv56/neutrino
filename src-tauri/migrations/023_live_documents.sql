-- A trashed document keeps its row and everything under it; the trash row hides it.
-- A later migration that rebuilds `documents` must drop and recreate this view.
CREATE VIEW live_documents AS
SELECT * FROM documents WHERE id NOT IN (SELECT id FROM trash WHERE kind = 'document');
