-- Scope folders to research sessions.
-- Existing folders inherit the session of the notes inside them; empty folders move to Quick Notes.

ALTER TABLE folders ADD COLUMN session_id TEXT REFERENCES research_sessions(id) ON DELETE SET NULL;

UPDATE folders
SET session_id = (
    SELECT n.session_id
    FROM notes n
    WHERE n.folder_id = folders.id AND n.session_id IS NOT NULL
    GROUP BY n.session_id
    ORDER BY COUNT(*) DESC, MIN(n.created_at) ASC
    LIMIT 1
)
WHERE session_id IS NULL;

INSERT INTO research_sessions (id, title, goal, phase, created_at, updated_at)
SELECT lower(
    hex(randomblob(4)) || '-' ||
    hex(randomblob(2)) || '-4' ||
    substr(hex(randomblob(2)), 2) || '-' ||
    substr('89ab', abs(random()) % 4 + 1, 1) ||
    substr(hex(randomblob(2)), 2) || '-' ||
    hex(randomblob(6))
),
'Quick Notes',
'Quick captured notes and ideas',
'exploration',
strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM folders WHERE session_id IS NULL)
  AND NOT EXISTS (SELECT 1 FROM research_sessions WHERE title = 'Quick Notes');

UPDATE folders
SET session_id = (
    SELECT id FROM research_sessions WHERE title = 'Quick Notes' ORDER BY created_at LIMIT 1
)
WHERE session_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_folders_session_id ON folders(session_id);
