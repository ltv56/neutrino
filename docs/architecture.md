# Architecture

Tauri 2 desktop app. React 19 UI talks to a Rust backend over `invoke`; the backend owns all data in SQLite.

## Layers

```
React (src/)                 Rust (src-tauri/src/)
pages, components, hooks     commands/        Tauri commands, thin
contexts (shared state)      database/        Database + repositories (sqlx)
services/ (invoke wrappers)  services/        clipboard + window context monitors
lib/, utils/ (pure logic)    core/            pure logic, no Tauri imports
                             http_server.rs   PDF streaming on loopback
                             documents/       file storage, PDF handling
```

- `src/services/*`: one wrapper per backend area; only `src/services/*` and the debug tools (`components/debug/*`, `TestOverlay`) call `invoke`; ESLint enforces it.
- `src-tauri/src/core/`: pure, unit-tested logic (`fts`, `ai_error`, `content_type`, `listener_state`). New pure logic goes here, not into commands.
- `commands/` parse arguments, call a repository, map errors to `String`.

## Data

SQLite file in the app data dir, WAL mode. Migrations in `src-tauri/migrations/` run at startup (`sqlx::migrate!`).

- Tables: research sessions, documents, notes, folders, note links, highlights, reading events.
- Full-text: `notes_fts` and `documents_fts` (FTS5, porter + unicode61), kept in sync by triggers. Queries go through `core::fts::to_prefix_query`.
- Compile-time checked queries use the offline cache in `src-tauri/.sqlx/`. After a schema or query change: `npm run db:update`.

## Runtime flows

- **Open a PDF**: UI asks for a document id, the loopback HTTP server (`127.0.0.1:43572-43581`, `GET /{token}/documents/{id}`, Range supported; the token is new each run, an Origin is checked when sent) streams the file from its stored path into pdf.js.
- **Notes and links**: `[[Title]]`, `[[doc:Title#5]]`, `[[note:Title]]`; page suffix `#N` or `#page=N` (`src/lib/wikilink.ts`). Links are stored in `note_links`.
- **Clipboard capture**: a Win32 listener (`clipboard-master`) emits the `clipboard-changed` event with text, detected content type and the foreground window. Off by default (`capture.json`, Settings > Reader & Editor); nothing reads the clipboard until it is turned on. Start/stop lifecycle is `core::listener_state`.
- **Save selected text**: `services/selection` reads the selection through UI Automation, else by a simulated copy that puts the clipboard back. `commands/capture.rs` saves the note (one per passage, or one per source with `one_note_per_source` in `capture.json`; that note keeps its source in `notes.capture_source`) and shows the `capture-card` window (`capture-card.html`, a second Vite entry). `services/overlay.rs` moves and shows that window through Win32, because Tauri's `show()` takes the focus, and says when another window comes to the front, so the card can close.
- **Inbox**: `notes.sorted_at` is NULL until the user keeps, moves or deletes a quick-saved note (`note_type` `capture` or `quick-capture`); the Inbox is the list of those notes. `note_move.rs` moves a note and returns its old place for Undo. Keeping and moving leave `updated_at` alone, because the capture card's Undo removes only a note that was never edited. The app hears about a move through the `note-moved` window event.
- **Window context**: `context_detection` reads the foreground window and process name; `context_monitor` emits `context-changed`.
- **AI**: `commands/ai.rs` calls Gemini with a shared client, 60 s timeout and model fallback (a rejected key stops at once, a 429 tries the next model).
- **Shell**: system tray, hide-on-close, global shortcuts (Ctrl+Alt+N main, Ctrl+Alt+Q floating note, Ctrl+Alt+S save selected text), single instance, a second `floating-note` window.

## Checks

```bash
npm run lint && npm test && npm run build
cd src-tauri && cargo test    # SQLX_OFFLINE=true works without a database
```

CI (`.github/workflows/ci.yml`) runs the same on Windows.
