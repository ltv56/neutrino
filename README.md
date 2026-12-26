# Neutrino

[![CI](https://github.com/ltv56/neutrino/actions/workflows/ci.yml/badge.svg)](https://github.com/ltv56/neutrino/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

A local-first reading workspace for researchers: read PDFs, take linked notes next to them and find anything again with full-text search. Desktop app built with Tauri 2 (Rust) and React 19. Early version (0.x), in active development.

![Neutrino: a note with wiki links on the left, the cited PDF on the right](docs/images/screenshot.png)

## Features

- **PDF reading:** tabs, split view, highlights with comments, page navigation (pdf.js).
- **Linked notes:** Markdown notes (CodeMirror 6) with wiki links to notes and PDF pages (`[[Note]]`, `[[doc:Paper#5]]`) and a backlinks panel.
- **Search:** full-text search over notes and your document library (SQLite FTS5), from a command palette (`Ctrl+K`).
- **Research sessions:** group documents and notes by topic.
- **Smart Capture:** off by default. Turned on in Settings, Neutrino watches the clipboard while it runs and offers text copied in other apps to the open note, with the source app and content type.
- **Save from any app:** select text anywhere and press `Ctrl+Alt+S`. It lands in the open session as a note with its source, and a small card lets you undo, add a thought or change the session (Windows only).
- **Always at hand:** system tray, floating note window and global shortcuts (`Ctrl+Alt+N` main window, `Ctrl+Alt+Q` floating note, configurable in Settings).

## Architecture

```mermaid
flowchart LR
  UI["React 19 UI<br/>components, contexts, services"] -- "invoke" --> CMD["Rust commands"]
  CMD --> REPO["Repositories (sqlx)"] --> DB[("SQLite + FTS5")]
  CMD --> CORE["core/<br/>pure, unit-tested logic"]
  CLIP["Clipboard and window monitors"] -- "events" --> UI
  HTTP["Loopback PDF server"] -- "range requests" --> UI
  CMD --> AI["Gemini client (disabled)"]
```

- All data stays on the machine: one SQLite file in WAL mode, migrations run at startup, FTS tables kept in sync by triggers.
- PDFs are streamed to pdf.js from a loopback server (`127.0.0.1` only, Origin check, Range support).
- Only `src/services/*` may call the backend; ESLint enforces it.
- PDFs and AI output are treated as untrusted: no raw HTML rendering, narrow Tauri capabilities, strict CSP.

Details: [Architecture](docs/architecture.md).

## Getting started

Requirements: Windows, Node.js 20.19+ or 22.12+, Rust 1.94+, Visual Studio C++ Build Tools, WebView2. Step-by-step setup: [INSTALLATION_GUIDE.txt](INSTALLATION_GUIDE.txt).

```bash
npm install
npm run tauri:dev     # run the desktop app
npm run tauri:build   # build an installer
```

AI features are disabled in this release.

## Testing

```bash
npm run lint && npm run lint:eslint && npm test   # TypeScript, ESLint, Vitest
cd src-tauri && cargo test                        # Rust tests
npm run build:e2e && npm run e2e                  # end-to-end smoke test on the real app
```

CI on Windows runs lint, tests, the build and dependency audits (`npm audit`, `cargo audit`) for pushes to `develop` or `master` and every pull request. End-to-end tests drive the real app through WebDriver on a scratch data directory. See [Testing](docs/testing.md) and the [performance baseline](docs/performance.md).

## Project structure

```
src/                React UI
  components/       feature folders (pdf, notes, links, sessions, smartcapture, ...)
  services/         the only callers of the Rust backend
  lib/, utils/      pure logic
src-tauri/
  src/commands/     Tauri commands, thin
  src/database/     repositories (sqlx)
  src/core/         pure logic, no Tauri imports
  src/services/     clipboard, window context, keychain, shortcuts
  migrations/       SQLite migrations
e2e/                WebDriver tests on the real app
```

## Status

Windows only for now; macOS is not supported yet. In progress: notes anchored to exact PDF passages and text search across every PDF page. Neither is in this release.

## Contributing

Bug reports and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems in private, see [SECURITY.md](SECURITY.md).

## License

[AGPL-3.0-or-later](LICENSE). Copyright (C) 2025-2026 leviathan (github.com/ltv56).
