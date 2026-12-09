-- 017 gave a folder holding notes from several sessions to one session; the other notes were listed nowhere.
-- Move those notes to the root of their own session.
UPDATE notes
SET folder_id = NULL
WHERE folder_id IS NOT NULL
  AND session_id IS NOT (SELECT f.session_id FROM folders f WHERE f.id = notes.folder_id);

-- 017 created Quick Notes with a different goal than the app uses.
UPDATE research_sessions
SET goal = 'Default session for quick notes and standalone notes'
WHERE title = 'Quick Notes' AND goal = 'Quick captured notes and ideas';
