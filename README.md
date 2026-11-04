# LSF-WebManage

> **Alpha software.** APIs, configuration keys and UI may change without notice. Test against a non-production cluster before depending on it.

A web UI and terminal UI for administering an IBM Spectrum LSF cluster. It wraps LSF CLI commands and a set of optional integrations so that routine host, queue and storage operations can be done from a browser instead of a shell.

Backend: Node.js + Express. Frontend: React + Vite. State lives in SQLite (sessions) and on the filesystem (logs, reports) — no external database required.

## What it does

- **Host management** — open/close hosts, list unavailable hosts, requeue jobs, drain and reboot through Ansible Tower workflows
- **Job and GPU status** — running jobs by user or queue, GPU availability, monitor hosts until their jobs finish
- **Queues** — inspect queue state and host membership
- **Monitoring** — live log streaming and host availability checks
- **GPFS health** — IBM Spectrum Scale `mmhealth` / `mmstartup` state surfaced in the UI
- **Reports** — weekly/monthly usage summaries, hardware state, power/CPU reports, CSV export
- **Notifications** — email alerts plus optional Zabbix and Grafana integration
- **Asset context** — optional read-only enrichment from a separate Inventory service (see [docs/INVENTORY.md](docs/INVENTORY.md); that service is not published yet)
- **TUI** — the same operations from a terminal via `TUI/bin/manage-cli.js`

## Screenshots

| | |
| --- | --- |
| ![Overview: cluster state, priority issues, queue pressure](docs/images/01-overview.webp)<br>**Overview** — cluster state, priority issues, queue pressure | ![Hosts: host workspace with details](docs/images/02-hosts.webp)<br>**Hosts** — search, inspect and stage host actions |
| ![Monitoring: drain and reboot sessions](docs/images/03-monitoring.webp)<br>**Monitoring** — drain/reboot sessions and history | ![Storage: node-level health](docs/images/04-storage.webp)<br>**Storage** — node-level health and scoped actions |
| ![Reports: usage analytics](docs/images/05-reports.webp)<br>**Reports** — usage analytics and CSV export | ![Hardware: hardware health and access](docs/images/06-hardware.webp)<br>**Hardware state** — health, power and access from management systems |

## Requirements

- **Node.js 22.12 or newer** — the server, build and test toolchain require Node 22.12+ (CI runs 22)
- **IBM Spectrum LSF** CLI (`bjobs`, `bhosts`, `bqueues`, `badmin`, …) on the `PATH`
- **IBM Spectrum Scale** CLI under `/usr/lpp/mmfs/bin` for storage health; passwordless SSH from the service account to GPU nodes for `nvidia-smi`; GPFS actions use `sudo -n mmhealth`/`mmstartup`, so grant the service account passwordless sudo for those two binaries (optional)
- **Linux host** — the backend shells out to LSF utilities and reads system accounts
- Optional: Ansible Tower/AWX for drain and reboot, Zabbix, Grafana, an inventory API, HPE OneView / Dell OME / Lenovo XClarity endpoints, SMTP for notifications

## Quickstart

```bash
git clone https://github.com/LostBoxArt/LSF-WebManage.git
cd LSF-WebManage

npm ci
cp .env.example .env
chmod 600 .env   # holds the session secret and integration tokens

# 1. the server refuses to start without a strong session secret
printf 'SESSION_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env

# 2. create a local admin (writes a bcrypt hash into .env)
printf '%s\n' 'your-password' | npm run setup-admin  # password never enters shell history

npm run build
node --env-file=.env src/server/index.js
```

The UI is served at <http://localhost:3001> (or whatever `PORT` you set). It binds to `127.0.0.1` by default; set `HOST=0.0.0.0` only behind a TLS reverse proxy that adds authentication.
`SERVER_BASE_URL` should match the public URL and defaults to `http://localhost:<PORT>`.

The terminal client lives in `TUI/` (it is not published to npm; install it from the checkout): `cd TUI && npm ci`, then either run
`node TUI/bin/manage-cli.js <command>` from the repo or install the wrapper with
`sudo TUI/install.sh`. It authenticates with `TUI_CLIENT_TOKEN` (set it in the
server `.env` and export the same value for the CLI); see
[docs/TUI-GUIDE.md](docs/TUI-GUIDE.md).

The server reads configuration from the process environment only; it does not parse `.env` itself. Load it with Node's built-in loader (Node 20.6+):

```bash
node --env-file=.env src/server/index.js
```

Do not `source .env` in a shell: values such as the bcrypt hash (`$2b$…`) and the app subtitle would be mangled by shell expansion.

For frontend development, `npm run dev` serves the React app through Vite (it proxies `/api` to port 3001); run the backend separately with `node --env-file=.env src/server/index.js`. `npm start` runs the backend without loading `.env`, so export the variables first (or use the `node --env-file` form).

## Configuration

`.env.example` is the canonical reference: every setting the application understands, grouped by subsystem, with placeholder values. Copy it to `.env` and fill in what you need. Never commit real tokens, passwords or hostnames.

It covers the server and session store, local admin credentials and the admin group, SMTP notifications, Tower drain/reboot callbacks, Zabbix, the inventory API, Grafana, hardware-state and power reports, HPE/Dell/Lenovo hardware APIs, GPFS paths, file ownership and frontend branding.

## Project layout

```
src/
  server/          Express API, services, integration clients, LSF/GPFS wrappers
  components/      React components
  hooks/  lib/     frontend shared code
TUI/               terminal client (manage-cli.js)
bash/              shell helpers used by the backend
scripts/           report generators (hardware state, power usage)
docs/              architecture, API, integrations, operations guides
tests/             Vitest suite
```

## Documentation

- [docs/OVERVIEW.md](docs/OVERVIEW.md) — features, status, navigation
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — components and data flow
- [docs/API-REFERENCE.md](docs/API-REFERENCE.md) — HTTP API
- [docs/LSF-INTEGRATION.md](docs/LSF-INTEGRATION.md) — LSF command usage
- [docs/BASH-INTEGRATION.md](docs/BASH-INTEGRATION.md) — shell integration
- [docs/TUI-GUIDE.md](docs/TUI-GUIDE.md) — terminal client
- [docs/MONITORING.md](docs/MONITORING.md), [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md)
- [docs/zabbix-integration.md](docs/zabbix-integration.md), [docs/ZABBIX-QUICK-START.md](docs/ZABBIX-QUICK-START.md)
- [docs/HW-STATE.md](docs/HW-STATE.md)
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md), [docs/THEMING.md](docs/THEMING.md), [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)
- [docs/ADAPTING.md](docs/ADAPTING.md) — every site assumption and how to change it
- [docs/INVENTORY.md](docs/INVENTORY.md) — optional asset-enrichment integration (upstream service not published yet)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Run `npm run test:ci` (lint + coverage) before opening a pull request.

## Security

See [SECURITY.md](SECURITY.md). Do not open public issues for vulnerabilities.

## Trademarks

IBM, IBM Spectrum LSF and IBM Spectrum Scale are trademarks or registered
trademarks of International Business Machines Corporation. This project is
not affiliated with, endorsed by, or sponsored by IBM. Other product names
(Ansible Tower/AWX, Zabbix, Grafana, OneView, OpenManage Enterprise, Lenovo
XClarity) are trademarks of their respective owners.

## License

Apache License 2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
