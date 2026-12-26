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
- `preimport-YYYY-MM-DD-HHMMSS.db`: before an export is imported, newest 3 kept.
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
4. The card and the log give the reason, and nothing is saved, for: nothing selected (also VS Code, which copies the whole line), a password field, Neutrino itself in front, a window running as administrator.
5. Save with the main window hidden in the tray: the note is there when it is shown again.
6. The card shows next to the selection and never takes the focus: keep typing in the other app while it is there. It hides after 4 s, not while the mouse is on it. X closes it at once; going to another window does too, except when saving failed.
7. Undo removes the note, its open tab, and the `Captures` folder if this capture made it. A note edited since then goes to the trash.
8. Saving fails (on a copy of the data dir, add a trigger that aborts inserts into `notes`): the card stays with Try again and Copy text.
9. On a chat page (ChatGPT): select rows of a table inside a message, save. The note keeps the rows, with a tab between cells.
10. Keep Ctrl+Alt down for 2 s after pressing S: the text is still saved. In a terminal or a PDF it is saved when the keys are released.
11. Press the shortcut many times on one selection: one note while the card is there. Press again just as the card hides (4 s): it comes back.
12. Double-click Undo and Try again: nothing under the card gets the second click, and a retried note stays.
13. In a terminal with nothing selected, keep Ctrl+Alt down and go to another window: nothing is copied or saved.
14. The card stays on the screen and off the selection: at the edges, maximized, in full screen, on a second monitor with another scale. No dark line at its right edge.
15. Press Add thought, or the shortcut again on the same text: the card opens. Type a thought, then Enter or Save: the app being read has the keyboard again and the thought is between the quote and the source. Esc drops what was typed; X, clicking away and going to another window keep it.
16. Click the name of the session on the card and pick another one with the mouse, and with Tab, Enter, arrows, Enter: the note moves to the Captures folder there, and an empty folder made for it is gone. Undo still removes the note.
17. Add a thought while the note is open in the editor: it appears there, and typing on does not remove it.
18. Settings > Reader & Editor > One note per source: on. Save two passages of one page: one note, named after the page, with the source on its first line and the passages in the order they were saved. A page that only counts messages, `(3) Chat`, keeps its note, and so does a note that was renamed or lost its first line.
19. In that note, Undo takes out only the last passage; with a thought a copy goes to the trash. Another session on the card moves only that passage. A thought goes under its own passage.
20. Save a passage while its note is open in the editor: it appears there, and typing on keeps both.

## Inbox (by hand)

1. Save text from another app, or save a floating note: the `Inbox` count in the sidebar rises. The tab lists both from every session, newest first.
2. `Keep` leaves the note where it is, `Move…` puts it in another session, the trash icon deletes it. Each toast has `Undo`. Opening or editing a note does not take it out of the Inbox.
3. Keys: arrows or `J` / `K`, `Enter` opens, `E` keeps, `M` moves, `Delete`, `Z` undoes one step at a time. They do nothing while a text field, a menu or the other pane has the focus.
4. Move a note to a session that has a note with the same title: it becomes `Title (2)` and `[[Title]]` in the old session follows. `Undo` reverts both.
5. `Move to session…` in the `…` menu of a sidebar note does the same for any note. An open editor keeps working and saves under the new title.
6. Pick another session on the capture card: that note is not in the Inbox.
7. `Stacks` shows one row for each source, `List` every note under its source; the choice is remembered. A stack opens five notes at a time and has `Keep all`, `Move all…` and delete, each with one `Undo`. `E`, `M` and `Delete` on a closed stack only open it.
8. Save the same passage twice: one row with `2 copies`. `Keep` and `Move…` take the newest, the older ones go to the Trash; `Undo` brings all back. A copy with words of your own, or in another session, stays a row of its own.
9. Delete an Inbox note and restore it from the Trash: it is in the Inbox again. A kept one is not.
10. Home (`+` for a new tab) shows one Inbox note under `Start`. `Keep`, `Move…` and delete work as in the tab, `Skip` shows the next one and leaves it in the Inbox. The text opens the note, `See all` opens the tab. With an empty Inbox there is no card. `Recent notes` leaves out notes that still wait in the Inbox; after `Keep` they can appear there.

## Find in a PDF (by hand)

- `Ctrl+F` in a PDF opens the bar; `Enter` / `Shift+Enter` move through the matches and wrap, `Esc` closes it and stays on the page. `Alt+Left` returns to where the search began.
- `Ctrl+F` again selects the text in the bar. While writing in a comment it does nothing; in a note it searches the note.
- Case, accents (`d` finds `đ`), line breaks and hyphens after a letter are ignored: `self-attention` is found when broken across lines, `GPT-3` also finds `GPT3`.
- Split view: the bar opens in the focused pane. `Esc` closes an open comment first, then the bar, never the split.
- A scanned PDF shows `No text in this PDF`.

## Tabs (by hand)

- `Ctrl+Tab` / `Ctrl+Shift+Tab` go along the tab strip and wrap; `Ctrl+W` closes the shown tab and shows its right neighbour, or the left one at the end. In a split they act on the focused pane.
- `Ctrl+W` on the last tab leaves a `New tab`, never closes the window. On the last tab of the right pane it closes the split. `Alt+Left` brings the closed tab back.
- Holding `Ctrl+W` closes one tab. Nothing happens while a dialog or `Ctrl+K` is open. Text typed just before is saved.

## Zoom a PDF with the wheel (by hand)

- `Ctrl`+wheel (or a touchpad pinch) over a PDF zooms around the pointer, 50% to 300%. The page is blurred while the wheel moves and sharp right after. `Ctrl+0` goes back to Fit.
- With the comment column open, zoom in until the comments move under the page, then back out: the column returns. Comments opened under the page close instead.

## Links in a PDF (by hand)

- A citation, section or figure link jumps to its place, also within one page; the place flashes once and `Alt+Left` returns to the exact spot left.
- A web or mail link shows its full address after a moment and opens in the system app. Only `http`, `https` and `mailto` are followed; scripts, attachments and links to files are ignored.
- Text can still be selected starting on a link. A link over commented text wins the click; the margin marker still opens the comment.
- A link to a missing place shows `This link leads nowhere in this PDF`.

## Contents of a PDF (by hand)

- A PDF with an outline shows `Contents` at the left end of the bar under the page (an icon in a narrow pane); one without an outline shows nothing.
- The list opens on the section being read. Arrow keys, `Home` and `End` move, `Enter` or a click goes there and closes it, `Esc` or a click elsewhere closes it. `Alt+Left` returns.

## Highlights of a paper (by hand)

- The panel button at the right end of the bar under the page opens `Highlights`, `Note` and `Links`. It stands beside the page, or under it in a narrow pane, and the next PDF opens with it as it was left. Its left edge can be dragged.
- `Highlights` lists every highlight and comment by page, in reading order; figures come last on their page. A click goes to the passage, which flashes, and `Alt+Left` returns. `Tab` into the list, then the arrow keys, `Home`, `End` and `Enter`.
- Turning the page moves the list along, unless the pointer is over it. Adding, recoloring, deleting and `Undo` show at once, in both panes of a split.
- The list follows the highlight filter: a line at the top says how many are hidden and why, with `Show`.
- While the list is open the comments beside the page step aside; the margin markers still open a card. The comments button closes the list and brings them back.
- A highlight linked to a note names it, in the list and on its card; a click opens the note in the `Note` tab, or goes to it when it is on screen in the other pane.

## Note beside a PDF (by hand)

- `Note` opens the note last used with the paper. Without one it lists the notes that link to the paper, with `New note` (named after the paper) and `Choose a note…`.
- `Quote to Note` and captured figures go into the note open there. The first quote of a paper without a note opens its note in the tab.
- `Change note` picks or creates another note. The split view button moves the note to the other pane and leaves the highlights, or closes the panel.
- The button beside `×` stacks the highlights above the note; a click on a tab shows that tab alone. Under the page there is room for one tab only.
- `Ctrl+F` and `Ctrl+H` search the note after a click in it, and the PDF after a click on the page.
- Type and switch tab, close the panel or open the split view at once: the last letters stay, also in the other pane when it shows the same note.

## Find and replace in a note (by hand)

- `Ctrl+F` in a note opens the same bar as in a PDF; selected text becomes the search. Case and accents are ignored. A match inside a quote outlines its card. `Esc` closes and returns to the text.
- `Ctrl+H` or the arrow opens the replace row. There accents must match, and quotes and link targets are left out of the count. `Nothing to replace` means only such matches exist.
- `Enter` in `Replace with` replaces the current match; `All` replaces the rest in one step. `Ctrl+Z` in the bar or in the note takes it back.
- Reading mode finds but cannot replace. Switching to another note closes the bar. In a split the bar opens in the focused pane.

## Capture a figure from a PDF (by hand)

- The dashed-box button beside `Comments`, or `Alt`+drag, draws a box on the page. `Esc` cancels; a tiny box is ignored.
- With a note open the picture lands in it, with `Undo` and `Change`. With none open a note picker appears by the box.
- Clicking the picture opens its page and the area flashes. The picture is drawn from the PDF; if the file cannot be read the card says so.
- Settings > Reader & Editor > `Add captured figures straight to the note` off: each box asks `Add to note`, `Comment` or `Keep on page`.
- Export to Markdown writes a figure as a text line with the title and page.

## Export a session or the library (by hand)

1. Session menu in the title bar, "Export Session…" (also `⋯` on a row of the Sessions page). Library page, `⋯` > "Export library…" for everything.
2. "Separate Markdown files": a new folder with `Notes/` and `Highlights/`, one file each, and `neutrino.json`, the data an import reads. With "PDF files" ticked, `PDFs/` holds a copy of each PDF.
3. "Single Markdown file": asks for a file name. With "PDF files" ticked it makes a folder instead: the `.md` and `PDFs/`.
4. Export twice into the same place: the second folder is "Name (2)", the first is untouched.
5. Cancel the system dialog: the export dialog stays open, nothing is written.
6. "Open folder" in the toast shows what was written.
7. Rename a stored PDF on disk, export with "PDF files": the rest is written and the toast says one PDF could not be found.

## Import an exported folder (by hand)

1. Library page, `⋯` > "Import exported folder…", or Settings > Data > "Select folder…". Pick a folder written by "Separate Markdown files".
2. The dialog says what will be added before anything is written. The same folder twice: "Everything in this folder is already in your library."
3. Change an exported note, import again: it is listed under "different content". "Skip" keeps yours, "Keep both" adds a copy, "Replace" takes the exported text.
4. Pick any other folder: "This folder isn't a Neutrino export.", nothing is written.
5. After an import the window reloads and a toast says what came in. `backups/` has a new `preimport-` file.
