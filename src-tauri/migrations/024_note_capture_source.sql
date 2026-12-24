-- The page or document whose passages a captured note collects. NULL for every other note.
ALTER TABLE notes ADD COLUMN capture_source TEXT;
