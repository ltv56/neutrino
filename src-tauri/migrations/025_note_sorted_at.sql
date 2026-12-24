-- When the user decided where a quick-saved note belongs. NULL keeps it in the Inbox.
ALTER TABLE notes ADD COLUMN sorted_at TEXT;
