# Testing

```bash
npm run lint && npm run lint:eslint && npm test
cd src-tauri && cargo test
```

## E2E smoke (real app, WebView2)

One-time setup:

```bash
cargo install tauri-driver
# msedgedriver must match the installed WebView2 version, put it on PATH
# https://msedgedriver.microsoft.com/<version>/edgedriver_win64.zip
```

Run:

```bash
npm run build:e2e   # debug build with the frontend embedded
npm run e2e         # starts the app on a scratch data dir, screenshot in e2e/out/smoke.png
E2E_DRIVER_PORT=4600 npm run e2e  # when Windows reserves 4444 (netsh int ipv4 show excludedportrange protocol=tcp)
```

`NEUTRINO_DATA_DIR` points the app at a scratch directory (never the real app data) and skips the single-instance check, so it runs next to a normal app.

Rust 1.94 or newer is required (sqlx 0.9). Update with `rustup update stable`.

## Database backups

Written at app start to `backups/` next to `neutrino.db` (in the app data dir):

- `daily-YYYY-MM-DD.db`: at the first start of each day, newest 7 kept. Closing the window only hides Neutrino to the tray, which is not a start.
- `manual-YYYY-MM-DD-HHMMSS.db`: Settings > Data > Back up now, newest 3 kept.
- `premigrate-<version>.db`: before a schema migration, newest 3 kept. `<version>` is the schema being left. If that file already exists, a second one with the date in its name is written.

Settings > Data can turn the daily copy off (the `premigrate` one is always made) and choose another folder. If that folder cannot be written, copies go to the default one. Two computers must not share one folder: their file names collide and each prunes the other's copies.

Restore: quit Neutrino from the tray, move `neutrino.db`, `neutrino.db-wal` and `neutrino.db-shm` to another folder (keep them until the restore is checked), copy the chosen backup in as `neutrino.db`, start the app. A `premigrate` backup restored into the same app version is migrated again.

## Trash (by hand)

- Delete a note: the sidebar `Trash` count rises; the Trash tab lists it with its session and date.
- `Restore` brings it back and the toast `Open` opens it. The trash icon (delete permanently) and `Empty Trash` ask first.
- Settings > Data > `Empty Trash automatically` (7 / 30 / 90 days, Never): a shorter limit that would remove notes now asks first.
- Auto-empty runs at app start and when the trash is read. An unreadable `trash.json` removes nothing.
- Library > `Delete from library` asks `Move to Trash?`; the toast `Undo` brings the document back. It leaves the Library, sessions, search and `[[` suggestions; its PDF stays on disk.
- Restoring a document brings back highlights, comments and sessions. A trashed highlight of a trashed document is refused until the document is restored.
- Deleting a document permanently (or emptying the Trash, or auto-empty) removes its PDF from the app data folder.
- Importing a PDF that is in the Trash asks first: `Restore` brings it back, `Import as new` adds an empty copy and leaves the Trash as it is, ✕ / `Esc` skips the file.
- Two trashed PDFs in one drop or multi-select are asked about one at a time.

## Clipboard capture (by hand)

Off by default. The setting is `capture.json` in the app data dir.

1. First start: the log has no `Clipboard listener started`; text copied in another app shows no card in an open note.
2. Settings > Reader & Editor > Offer copied text in notes: on. Copy in another app: the card appears.
3. Turn it off: the log says `Clipboard listener stopped`; copying shows nothing.
4. Restart with each state: the switch and the listener keep it.
5. Put invalid JSON in `capture.json` and restart: the switch is off.

## Save selected text (by hand)

`Ctrl+Alt+S` in any app saves the selected text as a note in the `Captures` folder of the open session (`Quick Notes` without one). Change or turn it off in Settings > Shortcuts (`shortcuts.json`).

```bash
cd src-tauri && cargo test selection -- --ignored --test-threads=1   # clipboard tests, on a private clipboard
```

1. Select text in a browser, a PDF in the browser, Word or a terminal and press the shortcut: the note holds the text as a quote with its line breaks, then the window title and the app. The other app keeps the focus.
2. Copy a picture or a file first, then save a selection: pasting still gives the picture or the file.
3. In a terminal running `ping` with nothing selected: the shortcut saves nothing and `ping` goes on.
4. The log says `[Capture] Not saved` with the reason for: nothing selected (also VS Code, which copies the whole line), a password field, Neutrino itself in front, a window running as administrator.
5. Save with the main window hidden in the tray: the note is there when it is shown again.

## Find in a PDF (by hand)

- `Ctrl+F` in a PDF opens the bar; `Enter` / `Shift+Enter` move through the matches and wrap, `Esc` closes it and stays on the page. `Alt+Left` returns to where the search began.
- `Ctrl+F` again selects the text in the bar. While writing in a note or a comment it does nothing.
- Case, accents (`d` finds `đ`), line breaks and hyphens after a letter are ignored: `self-attention` is found when broken across lines, `GPT-3` also finds `GPT3`.
- Split view: the bar opens in the focused pane. `Esc` closes an open comment first, then the bar, never the split.
- A scanned PDF shows `No text in this PDF`.
