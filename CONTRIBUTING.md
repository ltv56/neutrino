# Contributing

Bug reports and small fixes are welcome. For a feature or a larger change, open an issue first so the approach is agreed before you write code.

## Setup

See [Getting started](README.md#getting-started). Neutrino builds on Windows only for now.

## Pull requests

1. Branch from `develop`: `feature/...`, `fix/...`, `refactor/...` or `chore/...`.
2. Open the pull request against `develop`. `master` only receives releases.
3. Keep one behavior per commit, with a message like `fix: keep the comment being typed when its card moves`. Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`.
4. Add a test that fails without your change when it touches logic.
5. For a visible change, attach a screenshot in light and dark.

Run what CI runs:

```bash
npm run lint && npm run lint:eslint && npm test && npm run build
cd src-tauri && cargo test
```

The maintainer starts CI by hand for pull requests from outside.

## Code

- Pure logic goes to `src/lib/` or `src-tauri/src/core/`, without React or Tauri imports, and has tests.
- Only `src/services/` calls the Rust backend.
- No `any` in TypeScript; functional components only.
- PDFs, imported files and AI output are untrusted: no raw HTML rendering, no wider Tauri capabilities without a reason in the pull request.
- Comments give the reason, not what the code does.

More: [Architecture](docs/architecture.md), [Testing](docs/testing.md).

## Security

Report vulnerabilities in private, see [SECURITY.md](SECURITY.md).

## License

Contributions are licensed under [AGPL-3.0-or-later](LICENSE), like the rest of the project.
