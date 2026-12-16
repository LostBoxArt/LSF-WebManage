# LSF-WebManage

> **Alpha software.** APIs, configuration keys and UI may change without notice. Test against a non-production cluster before depending on it.

A web UI and terminal UI for administering an IBM Spectrum LSF cluster. It wraps LSF CLI commands and a set of optional integrations so that routine host, queue and storage operations can be done from a browser instead of a shell.

Backend: Node.js + Express. Frontend: React + Vite. State lives in SQLite (sessions) and on the filesystem (logs, reports) — no external database required.

**[Manuals](docs/README.md)** · [Install and upgrade](docs/INSTALLATION.md) · [Operator guide](docs/OVERVIEW.md) · [API](docs/API-REFERENCE.md) · [Terminal client](docs/TUI-GUIDE.md)

## What it does

- **Host management** — open/close hosts, list unavailable hosts, requeue jobs, drain and reboot through Ansible Tower workflows
- **Job and GPU status** — running jobs by user or queue, GPU availability, monitor hosts until their jobs finish
- **Queues** — inspect queue state and job counts
- **Monitoring** — live log streaming and host availability checks
- **GPFS health** — IBM Spectrum Scale `mmhealth` / `mmstartup` state surfaced in the UI
- **Reports** — weekly/monthly usage summaries, hardware state, power reports, CSV export
- **Notifications** — email alerts plus optional Zabbix and Grafana integration
- **Asset context** — optional read-only enrichment from a separate Inventory service (see [docs/INVENTORY.md](docs/INVENTORY.md))
- **TUI** — host, storage, monitoring and report commands via `TUI/bin/manage-cli.js`

## Screenshots

Illustrative screens use synthetic data. Available panels depend on configuration.

| | |
| --- | --- |
| ![Overview: cluster state, priority issues, queue pressure](docs/images/01-overview.webp)<br>**Overview** — cluster state, priority issues, queue pressure | ![Hosts: host workspace with details](docs/images/02-hosts.webp)<br>**Hosts** — search, inspect and stage host actions |
| ![Monitoring: drain and reboot sessions](docs/images/03-monitoring.webp)<br>**Monitoring** — drain/reboot sessions and history | ![Storage: node-level health](docs/images/04-storage.webp)<br>**Storage** — node-level health and scoped actions |
| ![Reports: usage analytics](docs/images/05-reports.webp)<br>**Reports** — usage analytics and CSV export | ![Hardware: hardware health and access](docs/images/06-hardware.webp)<br>**Hardware state** — health, power and access from management systems |

## Choose your features

The default installation uses LSF alone. It includes host and queue operations, drain monitoring and usage reports. No Inventory, vendor manager, Python collector, GPFS, GPU SSH or Tower service is required.

Use the [feature guide](docs/FEATURES.md) for independent switches, a single-vendor example, read-only snapshots and upgrade steps. Restart the backend and reload the browser after changing integrations.

## Requirements

- **Node.js 22.13+ on the 22.x line or Node 24+** and npm. CI targets 22 and 24.
- **IBM Spectrum LSF** CLI (`bjobs`, `bhosts`, `bqueues`, `badmin`, …) on the `PATH`
- Optional storage and GPU tools are described in the [feature guide](docs/FEATURES.md).
- **Linux host**, Bash and OpenSSL — the backend shells out to LSF utilities and reads system accounts
- Optional: Ansible Automation Platform, AWX or Tower for drain and reboot, Zabbix, Grafana, an inventory API, HPE OneView / Dell OME / Lenovo XClarity endpoints, SMTP for notifications

## Quickstart

Use a fresh checkout on a Linux LSF client. For a downloaded source archive, start in the extracted directory and skip the first two commands.

```bash
git clone https://github.com/LostBoxArt/LSF-WebManage.git
cd LSF-WebManage
npm ci
umask 077
cp .env.example .env
printf '\nSESSION_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env
npm run setup-admin
npm run build
npm start
```

Open <http://127.0.0.1:3001> and sign in as `admin` using the password you entered. Choose a unique, nonempty password of at most 72 bytes. The server listens on loopback by default. Check `/api/health` for liveness and `/api/health/ready` for LSF availability. Without LSF, expect a degraded readiness result.

On a remote LSF client, tunnel first: `ssh -L 3001:127.0.0.1:3001 <lsf-client>`. Host actions such as close, open and requeue need an account with LSF administrator rights. Read-only views work as any LSF user. If `npm ci` fails building bcrypt or sqlite3, install python3, make and a C++ compiler.

`npm start` loads `.env` if present. Do not source it in a shell because shell expansion can corrupt the bcrypt hash. For development, start `npm run dev` in another terminal. For a persistent deployment use the [Linux service and proxy manual](docs/INSTALLATION.md).

Install the terminal dependencies with `npm ci --prefix TUI`. See the [client manual](docs/TUI-GUIDE.md) before enabling the privileged shared token.

## Configuration

The [environment template](.env.example) groups settings by subsystem. Copy it to `.env` and fill in what you need. Never commit real tokens, passwords or hostnames.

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

The [manual index](docs/README.md) covers deployment, daily operations, troubleshooting, API clients, optional integrations and upgrade checks. Start with [site configuration](docs/ADAPTING.md) before enabling any external system.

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
