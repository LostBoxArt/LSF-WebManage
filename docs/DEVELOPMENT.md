# Development

Use Node 22.13+ on the 22.x line or Node 24+, npm and Python 3.10+. Run from the checkout root. The terminal client has its own lockfile. No live cluster or secrets are needed for the automated suite.

```bash
npm ci
npm ci --prefix TUI
npm run test:ci
npm run build
```

For local login follow the [quickstart](../README.md#quickstart). Run `npm start` in one terminal and `npm run dev` in another. The Vite proxy forwards `/api` to port 3001. An off-cluster server can serve the UI but cannot supply live scheduler results. Use a staging LSF client for interactive operations. Never point development at production state directories.

## Where to change behavior

| Change | Implementation | Checks |
| --- | --- | --- |
| Navigation and action confirmations | `src/components/operations`, `src/hooks` and `src/lib` | User flows, cancelled reviews, changed selections, 401 and stale data |
| API and identity | `src/server/app.js`, `api/routes` and `middleware` under `src/server` | Route contract, missing credentials and denied access |
| Host lifecycle | `src/server/services/command.service.js` and `src/server/utils/hostMonitoringManager.js` | RUN parsing, duplicate requests, recovery and Tower failures |
| Terminal command | `TUI/src/commands` and `TUI/src/executor.js` | CLI arguments, HTTP method and shared output |
| Optional collector | `scripts`, scheduler, store and corresponding route | Missing vendor, missing sample, normalization, permissions and contention |

Use TypeScript for frontend code, ES modules for the server and CommonJS in the terminal package. Use a narrow command grammar and validate each argument. Keep site-specific names in the environment. Add a non-secret sample setting and explain its default, units, failure mode and restart or rebuild requirements.

## Verification

```bash
npm audit --omit=dev --audit-level=high
npm audit --prefix TUI --omit=dev --audit-level=high
npm run test:ci
npm run build
python3 -m py_compile scripts/*.py scripts/lib/*.py
python3 scripts/check-docs.py
for script in bash/*.sh TUI/install.sh scripts/*.sh; do bash -n "$script" || exit 1; done
node TUI/bin/manage-cli.js --help
```

`npm run test:ci` runs lint and Vitest coverage. Use `npm test -- tests/server/lsf-commands.test.js` for a focused run or `npm run test:watch` while editing. The build runs TypeScript project compilation and Vite. See [test scope](../tests/README.md) and [CI](../.github/workflows/ci.yml).

Review `git status --short` and `git diff --check`. Commit source, manuals and intentional lockfile changes only. Follow the [staging checklist](STAGING-CHECKLIST.md) before deploying.

To publish a release, bump both package versions, date the changelog entry, commit and tag `v<version>`. Then attach `git archive --format=zip --prefix=LSF-WebManage-<version>/ -o LSF-WebManage-<version>.zip v<version>` and `dist-manual/Manual.html` from `npm run build:manual` at the tag. For service installation use [the Linux guide](INSTALLATION.md).
