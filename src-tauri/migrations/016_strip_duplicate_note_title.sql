-- The editor shows the note title once, so a first-line "# <title>" in the body is a duplicate.
-- Exact match only; updated_at is left alone because this is not a user edit.
UPDATE notes
SET content = ltrim(substr(content, length('# ' || title) + 1), char(10) || char(13))
WHERE substr(content, 1, length('# ' || title)) = '# ' || title
  AND (
    length(content) = length('# ' || title)
    OR substr(content, length('# ' || title) + 1, 1) IN (char(10), char(13))
  );
