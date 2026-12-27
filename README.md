<p align="center">
  <img src="docs/images/banner.svg" alt="LSF-WebManage: the operations console for IBM Spectrum LSF clusters" width="100%">
</p>

<p align="center">
  <a href="https://github.com/LostBoxArt/LSF-WebManage/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LostBoxArt/LSF-WebManage/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LostBoxArt/LSF-WebManage/releases"><img alt="Release" src="https://img.shields.io/github/v/release/LostBoxArt/LSF-WebManage?include_prereleases&label=release&color=14b8a6"></a>
  <img alt="Node 22.13+ or 24+" src="https://img.shields.io/badge/node-22.13%2B%20%7C%2024%2B-4B8BF7">
  <a href="LICENSE"><img alt="Apache 2.0" src="https://img.shields.io/badge/license-Apache--2.0-162236"></a>
</p>

<p align="center">
  <b><a href="docs/README.md">Manuals</a></b> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="docs/INSTALLATION.md">Install</a> ·
  <a href="docs/OVERVIEW.md">Operator guide</a> ·
  <a href="docs/API-REFERENCE.md">API</a> ·
  <a href="docs/TUI-GUIDE.md">Terminal client</a>
</p>

---

**Stop draining nodes from a shell session.** LSF-WebManage gives cluster operators one place to see what every host is doing, close it with a reason, wait for its running jobs to finish, reboot it through your automation and open it again. Every change is logged with the operator who made it.

It runs on any Linux LSF client next to the cluster you already have. No agents on compute nodes, no database server, no changes to LSF. It starts with LSF alone; storage, hardware, monitoring and automation integrations are opt-in.

> [!WARNING]
> **Alpha software.** APIs, configuration keys and UI may change between releases. Try it on a staging cluster first.

<p align="center">
  <img src="docs/images/01-overview.webp" alt="Overview: cluster state, priority issues, queue pressure and recent operator actions" width="100%">
  <br><sub>Overview: host states, priority issues, queue pressure and recent operator actions. All screenshots use synthetic data.</sub>
</p>

## What you get

<table>
  <tr>
    <td width="50%" valign="top"><b>🖥️ Host workspace</b><br>Search, filter and sort every host. Open, close or requeue one host or fifty, and review the exact list before anything runs.</td>
    <td width="50%" valign="top"><b>⏳ Tracked drains</b><br>Close a host and watch its running jobs count down to zero. Optionally reboot it through Ansible and reopen it after LSF comes back. Sessions survive a backend restart.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>🚦 Availability monitor</b><br>Periodic scans for unavailable hosts, with email or webhook alerts when the list changes.</td>
    <td width="50%" valign="top"><b>📊 Usage reports</b><br>Weekly and monthly usage per user, group and host, built from scheduler samples. CSV export included.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>🧱 GPFS / Spectrum Scale</b><br>Node-level <code>mmhealth</code> with scoped event resolution and startup. <i>Optional.</i></td>
    <td width="50%" valign="top"><b>🔧 Hardware state</b><br>Health, power and BMC links from HPE OneView, Dell OpenManage Enterprise and Lenovo XClarity. <i>Optional.</i></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><b>🔔 Zabbix in, alerts out</b><br>A Zabbix problem can start a drain on its own. Every action can notify by email or webhook. <i>Optional.</i></td>
    <td width="50%" valign="top"><b>⌨️ Terminal client</b><br>The same actions from a shell, <code>manage close-hosts node[001-004]</code> style. Handy over SSH.</td>
  </tr>
</table>

Plus a ⌘K / Ctrl+K command palette, a live action log, dark and light themes, and an HTTP API behind all of it.

## A maintenance drain, end to end

```mermaid
flowchart LR
  A[Operator, CLI<br>or Zabbix alert] -->|reason| B[Close host<br>in LSF]
  B --> C{One matching host<br>closed_Adm and RUN = 0?}
  C -- not yet --> C
  C -- yes, no reboot --> D[Stays closed<br>for manual work]
  C -- yes, reboot --> E[Ansible workflow<br>reboots node]
  E -->|controller confirms success| H{Reopen enabled?}
  H -- no --> D
  H -- yes --> F[Wait six minutes,<br>recheck workflow,<br>open and verify in LSF]
  B & D & F -.-> G[(Audit log<br>and notifications)]
```

A failed lookup never counts as an empty host. Suspended jobs do not count toward `RUN`, so check them before choosing a reboot. Automatic reopening requires controller read access to the launched workflow. A callback alone cannot reopen a node. See the [maintenance guide](docs/MONITORING.md) for failed workflows, conflicting requests and recovery.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/02-hosts.webp" alt="Hosts workspace"><br><b>Hosts</b>: search, select and stage host actions with full detail</td>
    <td width="50%"><img src="docs/images/03-monitoring.webp" alt="Monitoring sessions"><br><b>Monitoring</b>: active drain and reboot sessions and their history</td>
  </tr>
  <tr>
    <td><img src="docs/images/04-storage.webp" alt="GPFS storage health"><br><b>GPFS</b>: node-level health and scoped repair actions</td>
    <td><img src="docs/images/05-reports.webp" alt="Usage reports"><br><b>Reports</b>: usage analytics and CSV export</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/images/06-hardware.webp" alt="Hardware state"><br><b>Hardware state</b>: health, power and access from your management appliances</td>
  </tr>
</table>

## Pick your integrations

The default install needs only an LSF client. Everything else is switched on one setting at a time in `.env`; the [feature guide](docs/FEATURES.md) walks through each.

| Works out of the box | Opt-in |
| --- | --- |
| Hosts, queues and jobs from `bhosts`, `bqueues`, `bjobs` | GPFS health and actions · `GPFS_ENABLED` |
| Close, open, requeue and tracked drains | GPU status over SSH · `GPU_ENABLED` |
| Availability scans | Reboot after drain via AAP, AWX or Tower · `TOWER_ENABLED` |
| Usage reports and CSV export | Hardware state and power reports · `HW_STATE_ENABLED`, `POWER_REPORT_ENABLED` |
| Local admin plus Unix group sign-in | Zabbix-triggered drains · `ZABBIX_ENABLED` |
| Terminal client | Email and webhooks · `EMAIL_ENABLED`, `WEBHOOK_ENABLED` |
| HTTP API for your own scripts | Grafana tiles and [LSF-Inventory](https://github.com/LostBoxArt/LSF-Inventory) asset details · `GRAFANA_INFRA_ENABLED`, `INVENTORY_ENABLED` |

## Quickstart

You need Linux, Node.js 22.13+ (22.x) or 24+, OpenSSL and the LSF commands on the `PATH`. For a downloaded release archive, start in the extracted directory and skip the first two commands.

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

Open <http://127.0.0.1:3001> and sign in as `admin` with the password you just set (up to 72 bytes). `/api/health` reports liveness and `/api/health/ready` reports LSF availability; without LSF, expect a degraded result.

- **Remote LSF client?** Tunnel first: `ssh -L 3001:127.0.0.1:3001 <lsf-client>`. The server listens on loopback by default.
- **Permissions.** Close, open and requeue need an account with LSF administrator rights. Read-only views work as any LSF user.
- **Build errors.** If `npm ci` fails building bcrypt or sqlite3, install python3, make and a C++ compiler.
- **Don't `source .env`.** `npm start` loads it directly; shell expansion would corrupt the password hash.

For a systemd service behind a TLS proxy, follow the [installation guide](docs/INSTALLATION.md). For development, run `npm run dev` in a second terminal.

## From the terminal

```bash
npm ci --prefix TUI && bash TUI/install.sh      # links ~/.local/bin/manage

manage list-closed --sort jobs
manage close-hosts 'node[001-004]' --user ops --reason "Firmware update"
manage monitor-host node001 --user ops --reason "Firmware update" --reboot
manage reports weekly 2026-W03 --format json
```

The client uses a shared token with administrator rights. Read the [terminal manual](docs/TUI-GUIDE.md) before handing it out.

## Under the hood

One Node.js process serves the React UI and the Express API. Sessions live in SQLite; logs, reports and snapshots live on the local filesystem. The backend calls LSF and Spectrum Scale commands through fixed command builders: host and user names are validated, every argument is quoted, and free-form commands are rejected.

```
src/server/    Express API, auth, LSF/GPFS wrappers, drains and reports
src/           React UI (components/, hooks/, lib/)
TUI/           terminal client
scripts/       Python hardware and power collectors, manual builder
docs/          operator, integration and API manuals
tests/         Vitest suite plus quickstart smoke test
```

The [architecture guide](docs/ARCHITECTURE.md) explains the boundaries. The [site configuration guide](docs/ADAPTING.md) lists every naming and path assumption and the setting that changes it.

## Documentation

Start at the [manual index](docs/README.md), or download `Manual.html` from the [releases page](https://github.com/LostBoxArt/LSF-WebManage/releases). From alpha.6 onward, the single file includes every guide, screenshot and style. You can read and navigate it without a network connection. External links open only when you select them.

## Contributing and security

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md) and run `npm run test:ci` first. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## License and trademarks

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

IBM, IBM Spectrum LSF and IBM Spectrum Scale are trademarks or registered trademarks of International Business Machines Corporation. This project is not affiliated with, endorsed by, or sponsored by IBM. Other product names (Ansible, AWX, Zabbix, Grafana, OneView, OpenManage Enterprise, Lenovo XClarity) are trademarks of their respective owners.
