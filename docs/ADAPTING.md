# Adapting LSF-WebManage to your site

LSF-WebManage is written for a typical LSF deployment. Everything a site
configures is either an environment variable, a file you can edit in one place,
or documented below with the exact workaround. Nothing in
the code assumes a specific cluster name, domain, group or storage vendor.

If a knob is missing for your site, the "Workaround" column says what to change
and how small the change is.

## 1. Identity, access and host naming

| Assumption | Default | Knob | Workaround if it does not fit |
| --- | --- | --- | --- |
| DNS suffix appended to short hostnames | none (suffix left untouched) | `CLUSTER_HOST_DOMAIN` | Leave empty if your LSF hosts are already resolvable by short name. |
| Group allowed to sign in | `admins` | `ADMIN_GROUP` | The login check is `id -Gn <user>` membership; use your own admin group. Any user whose primary or supplementary group matches is allowed. |
| Local fallback admin | none | `WEB_MANAGE_LOCAL_ADMIN_USERNAME`, `WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH` | Run `npm run setup-admin -- '<password>'` to write the hash to `.env`. Without these, only directory (`getent`/`su`) logins work. |
| Session signing key | none — server refuses to start | `SESSION_SECRET` | `openssl rand -hex 32`. |
| BMC/iLO hostname suffix for hardware links | `-ilo` | `BMC_HOST_SUFFIX` (server, collectors), `VITE_BMC_HOST_SUFFIX` (UI, build time) | Set to `-bmc`, empty, or whatever your BMCs use. The collectors and the UI must agree. |
| Lab group naming for job attribution | `<lab>-grp` | `LAB_GROUP_SUFFIX` | The parser is `^([^-]+)<suffix>$` on the user's primary group; the capture is the lab name. Groups that do not match are simply not attributed. If your labs cannot be derived this way, job usage still reports per user. |

## 2. Paths and file ownership

| Assumption | Default | Knob | Workaround |
| --- | --- | --- | --- |
| Log directory | `<repo>/data/logs` | `LOG_DIR` | Any writable path. The shipped unit uses `/var/log/lsf-webmanage`. |
| Data directory (state, reports, caches) | `<repo>/data` | `DATA_DIR` | Move to local disk; do not put it on a clustered filesystem. |
| Session database | `<repo>/data/sessions.sqlite` | `SESSION_DB_DIR`, `SESSION_DB_NAME` | Must be local disk. |
| Files created by the service are chowned | none (skipped) | `FILE_OWNER`, `FILE_GROUP` | Set both when the app runs as root and another account consumes the reports; unset means the process user owns everything. |
| GPFS binaries | `/usr/lpp/mmfs/bin` | `GPFS_BIN_DIR` | Only used for GPFS health/start actions. |

## 3. LSF and GPFS

GPFS actions run `sudo -n mmhealth` / `sudo -n mmstartup`. Either grant the
service account passwordless sudo for those two binaries or run the service
with the rights it needs.

* Requires **IBM Spectrum LSF 10.1+** with JSON output on `bjobs`/`bhosts`/`bqueues`
  (see `docs/LSF-INTEGRATION.md`). Older LSF versions need the JSON wrapper
  replaced in `src/server/utils/lsfCommands.js`.
* LSF binaries must be on `PATH` for the service account. Under systemd, set
  `LSF_ENVDIR` in `.env` (the unit loads `/opt/lsf-webmanage/.env`) or source
  the LSF profile in an `EnvironmentFile`.
* Queue names are not hardcoded. The **only** LSF resource assumptions are the
  command verbs (`badmin ho`, `brequeue`, `bhosts`, …); see
  `src/server/utils/shell.js` if your site wraps them.
* GPFS actions shell out to `mmhealth`/`mmstartup`; sites without Spectrum
  Scale should hide the GPFS section in `OperationsConsole.tsx` or leave the
  GPFS tab unused — no other code path calls it.

## 4. Grafana / Zabbix metrics (the summary tiles)

The infrastructure summary reads Zabbix panels through Grafana. Every name it
sends is configurable:

| What | Knob |
| --- | --- |
| Grafana base URL, service token or basic auth | `GRAFANA_INFRA_ENABLED`, `GRAFANA_BASE_URL`, `GRAFANA_SERVICE_TOKEN` / `GRAFANA_USERNAME` / `GRAFANA_PASSWORD` |
| Org, access host, TLS skip | `GRAFANA_ORG_ID`, `GRAFANA_ACCESS_HOST`, `GRAFANA_INSECURE_SKIP_TLS_VERIFY` |
| Datasource names | `GRAFANA_ZABBIX_DATASOURCE_NAME`, `GRAFANA_ELASTICSEARCH_DATASOURCE_NAME` |
| Zabbix host groups queried | `GRAFANA_TOTAL_NODES_GROUP`, `GRAFANA_TOTAL_USERS_GROUP`, `GRAFANA_ACTIVE_USERS_GROUP`, `GRAFANA_PROTOCOL_NODES_GROUP` — leave empty to skip the summary |
| Zabbix **item** names | `GRAFANA_ITEM_MAP` (JSON), e.g. `{"totalNodes":"Servers","totalUsers":"Total users","runningJobs":"Running","totalRamTb":"check_ram"}` |

Key names for `GRAFANA_ITEM_MAP` are the summary fields in
`src/server/utils/infrastructureMetricsClient.js` (`totalNodes`, `totalUsers`,
`activeUsers`, `runningJobs`, `pendingJobs`, `suspendedJobs`, `cpuPct`,
`gpuPct`, `gpuMemPct`, `gpuRequestedPct`, `sharedUsedSlots`,
`serviceUsedSlots`, `gpfsWaiters`, `gpfsQuorumNodes`, `gpfsManagerNodes`,
`isilonNodes`, `isilonDownNodes`, `powerKw`, `totalRamTb`, `okProtocolNodes`,
`openHosts`, `closedAdmHosts`, `closedBusyHosts`, `closedFullHosts`,
`closedLimHosts`, `unavailableHosts`, `unreachableHosts`).

**Workaround:** if your Grafana does not expose a metric, map it to another
item, or leave the group empty. Missing series render as `n/a`; the rest of the
console is unaffected. If your storage is not Isilon, point the `isilonNodes`
/ `isilonDownNodes` keys at your own storage metrics (the field names are kept
for API compatibility).

## 5. Queue slot fields and the API contract

`sharedUsedSlots` and `serviceUsedSlots` are **API field names**, not queue
names: they describe a shared queue and a service queue, which is the only
site-shaped vocabulary left in the JSON API.

If you want different names, the change is mechanical and contained:

1. `src/types/operations.ts` – the `queues` type.
2. `src/server/utils/infrastructureMetricsClient.js` – the summary definition
   keys and your `GRAFANA_ITEM_MAP`.
3. `src/components/operations/OperationsConsole.tsx` – the two labels.
4. `tests/**` and `docs/API-REFERENCE.md` – expectations.

Everything else (dashboard, exports, reports) reads the type, so TypeScript
points at every site that needs updating.

## 6. Ansible Tower / AWX

| Setting | Knob |
| --- | --- |
| Enable drain/reboot workflows | `TOWER_ENABLED` |
| API base | `TOWER_BASE_URL` (e.g. `https://tower.example.com`) |
| Credential | `TOWER_TOKEN` |
| Workflow template that opens/reboots a host | `TOWER_WORKFLOW_TEMPLATE_ID` — **you must create your own**; the default `0` is a placeholder |
| Callback back into this app | `TOWER_CALLBACK_URL`, `TOWER_CALLBACK_TIMEOUT_MS` |

The workflow contract is described in `docs/MONITORING.md`. Without Tower,
monitoring still works; only automated drain/reboot is unavailable and the UI
falls back to manual instructions.

## 7. Notifications and reports

* Channels are opt-in: email (`EMAIL_ENABLED`, `SMTP_*`) and console via
  `notificationConfig.js`; webhooks are configured in
  `src/server/config/server.config.js` (`webhook.enabled` / `webhook.urls`).
  With no channel enabled the server still starts and logs a warning.
* Timestamps use the **server locale and time zone** (`toLocaleString()`);
  set `TZ` in the unit if you want a fixed zone.
* Weekly reports use **ISO 8601 weeks (Monday–Sunday)** and the ISO week-year
  in the period string (`2026-W03`).
* The "labs" cache refreshes during a quiet window defined in server local time
  (`02:00–06:59` server local time, in `src/server/utils/labCache.js`). Edit that constant if your
  night window differs.

## 8. Hardware and power data

The vendor collectors (`scripts/hw_state_report.py`,
`scripts/all_vendor_power_cpu_report.py`) expect HPE OneView, Dell OpenManage
Enterprise and Lenovo XClarity REST APIs. Configure:

`HPE_BASE`, `HPE_USER`, `HPE_PASS`, `DELL_BASE`, `DELL_USER`, `DELL_PASS`,
`LXCA_BASE`, `LXCA_USER`, `LXCA_PASS`, plus `MANAGE_BASE` so the collectors can
ask this app for the LSF host list.

Each vendor is optional: unreachable vendors are recorded as errors in the
snapshot, and `HW_STATE_ENABLED` / `POWER_REPORT_SCHEDULE_ENABLED` can be left
off. Nothing in the core UI depends on these reports existing.

## 9. TUI authentication

The terminal client authenticates with `X-Client-Type: tui` **plus** a shared
secret in `X-Client-Token`. Set `TUI_CLIENT_TOKEN` in the server environment and
export the same value for the CLI (or put `clientToken` in its config file).
Without `TUI_CLIENT_TOKEN` the server ignores the TUI header entirely and the
CLI gets `401` — it must then use a normal session.

## 10. Branding and UI text

`VITE_APP_NAME`, `VITE_APP_SUBTITLE` (build-time), and the files in
`public/favicon/`. Rebuild after changing them.

## 11. Defaults you may want to change

These are known and deliberate for the alpha; none of them identifies a site:

* The unit `lsf-webmanage.service` assumes `/opt/lsf-webmanage` and a
  `webmanage` service account.
* The Zabbix item defaults match the sample dashboards; override with
  `GRAFANA_ITEM_MAP` (section 4).
* `docs/**` examples use `example.com`, `cn…`→`node…` placeholder hosts and a
  synthetic 50-node fleet.

If you adapt the app and want to upstream a knob, see `CONTRIBUTING.md`.
