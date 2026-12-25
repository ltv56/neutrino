-- The title printed on the paper; `title` holds the file name. NULL: not read yet. Empty: none found.
ALTER TABLE documents ADD COLUMN paper_title TEXT;
