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
- `premigrate-<version>.db`: before a schema migration, newest 3 kept. `<version>` is the schema being left. If that file already exists, a second one with the date in its name is written.

Restore: quit Neutrino from the tray, move `neutrino.db`, `neutrino.db-wal` and `neutrino.db-shm` to another folder (keep them until the restore is checked), copy the chosen backup in as `neutrino.db`, start the app. A `premigrate` backup restored into the same app version is migrated again.
