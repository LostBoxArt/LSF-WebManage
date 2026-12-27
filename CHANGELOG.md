# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses semantic versioning once it leaves alpha.

## [Unreleased]

- The manual generator embeds local images and replaces online badges with text. The build rejects remote dependencies. The alpha.6 release attachment was refreshed without changing its source archive.

## [0.0.7-alpha.6] - 2026-12-27

- `GET /api/health` reports the server version. Updated the terminal client dependency lock and refreshed Vite, jsdom and their dependencies.
- CLI monitoring status now has a short summary and `--format json` for scripts.
- Maintenance uses the hostname returned by LSF and handles short and fully qualified names consistently. Conflicting saved sessions move to failed history before any automation runs.
- The console marks unavailable and stale data, avoids duplicate startup queries and sends the displayed session ID when cancelling maintenance.
- Maintenance now requires an unambiguous zero RUN count on an administratively closed host. Conflicting repeat requests are rejected. Zabbix returns 409 for conflicts and 503 when the initial LSF status check fails. A failed monitoring start after closure leaves the host closed.
- Tower callbacks are informational. Grant the service read access to launched workflows. Reopening requires controller confirmation and a verified LSF status.
- Linked the companion [LSF-Inventory](https://github.com/LostBoxArt/LSF-Inventory) project from the README and Inventory guide.

## [0.0.7-alpha.5] - 2026-12-16

- New README with a banner, feature overview, drain diagram and integration table. Added a 1280×640 social preview image.
- `npm run build:manual` also rewrites raw HTML links and images.

## [0.0.7-alpha.4] - 2026-12-16

- Added `TOWER_API_PREFIX` so reboot workflows work with AWX and classic Tower (`/api/v2`) as well as Ansible Automation Platform (default `/api/controller/v2`).
- `POST /api/execute` returns 400 instead of 500 for an empty host list or a missing close or monitor reason.
- Fixed the terminal client ignoring `--format` on subcommands and treating `monitor-host -i` as interactive mode.
- Approved the native install scripts for bcrypt, sqlite3 and esbuild so newer npm releases keep building them.
- Renamed `WEB_MANAGE_LOCAL_ADMIN_USERNAME`, `WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH`, `WEB_MANAGE_CONFIG` and `MANAGE_BASE` to `LOCAL_ADMIN_USERNAME`, `LOCAL_ADMIN_PASSWORD_HASH`, `LSF_WEBMANAGE_CONFIG` and `LSF_WEBMANAGE_URL`. The old names still work. `npm run setup-admin` rewrites an old hash line under the new name.
- The environment template now uses the code defaults under `./data` for logs and report snapshots, so features enabled after the quickstart write to a writable directory.
- Added `npm run build:manual` to generate the offline `Manual.html`; CI fails on a broken manual link.
- Shortened the theming guide to the project's own tokens, primitives and review checklist.
- Renamed manuals: `POWER.md`, `ZABBIX.md`, `ZABBIX-WEBHOOK.md` and `STAGING-CHECKLIST.md`. Corrected several documented status codes and defaults.

## [0.0.7-alpha.3] - 2026-12-16

- Added [LSF-only defaults and independent integration settings](docs/FEATURES.md). Upgrades must opt into GPFS, GPU status and power reports. Disabled Tower blocks reboot requests before host changes.
- Both collectors skip unconfigured managers. Inventory enrichment obeys its switch. Existing snapshots can be served without vendor access.
- Added installation checks for first login and read-only reports on Node 22 and 24.

## [0.0.7-alpha.2] - 2026-12-16

- Added installation, operator, upgrade, power, Zabbix handoff and release manuals. CI checks local documentation links and API coverage.
- Updated the Node toolchain and dependency locks. Use Node 22.13+ on 22.x or Node 24+.
- The CLI installer now creates a per-user link to an existing install. Install dependencies first. It no longer installs system packages, rewrites shell profiles or removes old files.
- Terminal watches submit a drain once. GPFS mutations require explicit node scope. Token authentication is request-scoped.
- System login checks exact group names. Maintenance rejects missing RUN data.
- Fleet power collection follows LSF membership. Configure `DELL_POWER_REPORT_ID` to enable the optional OME fallback. Scheduled power collection now honors its switch and targeted refreshes cannot substitute a fleet file.
- The Zabbix probe uses an environment credential and sends only read requests. The monitor endpoint rejects string values for reboot and reopen.

## [0.0.7-alpha.1] - 2026-11-02

### Security

- `HOST` defaults to loopback; a CSRF origin guard protects state-changing calls.
- Session ids rotate on login, the cookie is set before the response, and login
  failures return generic 401s with a bounded per-IP throttle.
- Legacy `/api/execute` commands are matched against strict grammars; internal
  LSF helpers remain trusted, callers cannot reach the shell.
- A duplicate unauthenticated Tower callback route was removed. The remaining
  route requires `TOWER_CALLBACK_TOKEN` in the `X-Callback-Token` header.
- TLS verification is on by default for Tower, SMTP, the TUI and the Python
  collectors; each has an explicit opt-out variable.
- Data, state and session files are created 0600 in 0700 directories; the Zabbix
  key store is 0600 and compared in constant time.
- CSP drops `unsafe-inline`/`unsafe-eval` for scripts and adds `frame-ancestors`;
  responses set `X-Frame-Options` and `Referrer-Policy`.
- Report downloads validate filenames; Zabbix keys live under `DATA_DIR`.
- `SESSION_SECRET` must be at least 32 characters and the placeholder is
  rejected at startup. Scheduler and monitoring intervals are validated.

### Fixed

- TUI clients authenticate with `TUI_CLIENT_TOKEN`; the client-type header alone
  no longer grants access.
- `/api/closed-hosts` works again, and manual lab-cache refresh parses the
  `check_jobs` table correctly.
- Weekly periods (`YYYY-WNN`) use the ISO calendar in reports and exports.
- Disabled notification channels are skipped instead of logging errors; the
  ERROR log level reaches the console again.
- `GRAFANA_ITEM_MAP` keys match the queue fields; the BMC suffix can be empty.
- TUI commands hit the real endpoints, render non-`output` payloads, accept
  host ranges, and the installer no longer deletes the application root.
- `npm run build` typechecks the project, and ESLint now covers the server code.

### Changed

- CI runs Node 22, audits TUI dependencies, and syntax-checks Python and shell
  scripts.
- Quickstart loads `.env` with `node --env-file` instead of shell sourcing.
- Documentation: adaptation guide, inventory contract, accurate auth/API docs,
  Node floor, and a single release history.

### Added

- `docs/ADAPTING.md` and `docs/INVENTORY.md`.
- `BMC_HOST_SUFFIX` / `VITE_BMC_HOST_SUFFIX`, `GRAFANA_ITEM_MAP`,
  `MONITORING_TIMEOUT_MS`, `TOWER_CALLBACK_TOKEN`, SMTP auth/TLS variables and
  webhook environment variables.
- Optional vendor/hardware collectors honour `TUI_CLIENT_TOKEN` and
  `VENDOR_INSECURE_SKIP_TLS_VERIFY`.
