# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses semantic versioning once it leaves alpha.

## [0.0.7-alpha.1] - 2026-11-02

### Security

- The server binds to `127.0.0.1` by default (`HOST` overrides) instead of all
  interfaces.
- Reports and error-log endpoints require a session; the legacy `/api/execute`
  string path only accepts the documented command set.
- Tower callbacks require `TOWER_CALLBACK_TOKEN`; the token is appended to the
  callback URL handed to Tower.
- Session ids rotate on login; login attempts are throttled per IP/username and
  failures return a generic 401.
- Shell helpers reject unparsed arguments in `check_closed_hosts`, `monitor_host`
  and unknown GPFS actions; usernames are validated and quoted.
- CSP drops `unsafe-inline`/`unsafe-eval` for scripts and adds `frame-ancestors`;
  responses set `X-Frame-Options` and `Referrer-Policy`.
- Zabbix key store files are 0600 and compared in constant time; the systemd
  unit sets `UMask=0077` and restart limits.
- Scheduler intervals and the host-monitor interval are validated, and `PORT`
  must be a valid TCP port.

### Fixed

- TUI clients need the shared `TUI_CLIENT_TOKEN`; the `x-client-type` header
  alone no longer grants root.
- Report download path traversal: filenames are validated before use.
- `SESSION_SECRET` must be 32+ random characters and the shipped placeholder is
  rejected at startup.
- Weekly report periods (`YYYY-WNN`) are resolved with the ISO calendar, and
  the CSV export honours the requested period.
- Zabbix API keys are stored under `DATA_DIR` instead of the process cwd.
- Notification channels that are disabled are skipped instead of erroring.
- `logError()` output reaches the console again (ERROR level was coerced to
  INFO).
- `GRAFANA_ITEM_MAP` keys match the renamed queue fields.
- BMC suffix can be empty (no suffix) consistently in the server, collectors
  and UI.
- TUI: direct commands hit the real endpoints, output renders for non-`output`
  payloads, `reports` sends valid periods, the installer no longer deletes the
  application root or the server unit, config path is `.lsf-webmanage.json`,
  Node floor is 20.
- `npm run build` now typechecks the project (`tsc -b`).

### Changed

- CI runs Node 22 (vitest 5 support floor) and audits TUI dependencies.
- Quickstart loads `.env` with `node --env-file` instead of shell sourcing,
  which corrupted bcrypt hashes and spaced values.
- `TOWER_CALLBACK_URL` defaults to empty so it follows `SERVER_BASE_URL`.
- The systemd unit declares `StateDirectory`/`LogsDirectory`; `.env.example`
  defaults to repo-local `./data` and `./logs`.
- Unused frontend dependencies removed and third-party notices updated.

### Added

- `docs/ADAPTING.md`: every reference-site assumption with its configuration
  knob or documented workaround.
- `docs/INVENTORY.md`: the optional asset-enrichment integration contract, and
  the note that the upstream Inventory service is a future FOSS project that is
  not published yet.
- `BMC_HOST_SUFFIX` / `VITE_BMC_HOST_SUFFIX` to configure the BMC hostname
  suffix used for hardware links and by the vendor collectors.
- `GRAFANA_ITEM_MAP` JSON override for Zabbix summary item names.
- Weekly usage reports use ISO 8601 weeks (Monday–Sunday) and the ISO
  week-year in the period string.

- First public alpha release of LSF-WebManage.
- `.env.example` as the canonical environment reference.
- The systemd unit loads `.env` via `EnvironmentFile=-/opt/lsf-webmanage/.env`.
- Configurable lab group suffix (`LAB_GROUP_SUFFIX`, default `-grp`).
- Documentation examples use a fictional demo cluster.
- GitHub Actions CI running lint, tests and build on Node 20 and 22.

### Changed in documentation

- API queue fields renamed to `sharedUsedSlots` / `serviceUsedSlots` (were
  reference-site queue names); see `docs/ADAPTING.md` if you need other names.
- `follow-redirects` pinned to a patched release so the CI audit step passes.

- Documentation and repository metadata describe a generic LSF cluster.
- Local admin credentials are read from the environment (`WEB_MANAGE_LOCAL_ADMIN_USERNAME`, `WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH`, `LOCAL_ADMIN_EXTRA_USERS`).
- Generic configuration defaults: Grafana organization `1` and Tower workflow template `0`.
- Notification timestamps render in the server's local time.
- The off-peak report window uses the server's local time.
- `SESSION_SECRET` is now mandatory (40+ random characters); the server refuses to start without it.

## Pre-release history

- 2026-03-06: monitor-host flows on the Web and TUI surfaces now use `MONITOR_HOST_STRUCTURED`; the legacy `monitor_host` command remains compatibility-only.
- 2026-03-06: shell-bound host and user inputs are validated and quoted; exact `EXEC_HOST` matching no longer confuses similarly named hosts; UI auto-refresh enforces a 30-second minimum interval and does not overlap.
- 2026-02-12: empty-state rendering fixed for `check_unavailable_hosts`.
- 2025-12-18: closed-hosts table gained a Monitor action (monitor only, or monitor + restart).
- 2025-10: monitoring timeout and running-job tracking fixes.
- 2025-Q2: Zabbix integration and CSV exports.
- 2025-Q1: Tower integration and enhanced notifications.
- 2024-Q4: initial release.
