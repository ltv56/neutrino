-- Deleted items leave their own tables, so no query or unique index has to skip them.
CREATE TABLE trash (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    payload TEXT NOT NULL,
    deleted_at TEXT NOT NULL
);
