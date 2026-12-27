# Adapting LSF-WebManage to your site

Use the [environment template](../.env.example) and [installation guide](INSTALLATION.md). Defaults below describe an unset variable and match the [environment template](../.env.example). The [installation guide](INSTALLATION.md) moves state to `/var/lib` and logs to `/var/log`. Restart the backend after environment changes. Rebuild for frontend settings.

## 1. Identity, access and host naming

| Assumption | Default | Knob | Workaround if it does not fit |
| --- | --- | --- | --- |
| DNS suffix appended to short hostnames | none (suffix left untouched) | `CLUSTER_HOST_DOMAIN` | Leave empty if your LSF hosts are already resolvable by short name. |
| Group allowed to sign in | `admins` | `ADMIN_GROUP` | The login check is `id -Gn <user>` membership; use your own admin group. Any user whose primary or supplementary group matches is allowed. |
| Local fallback admin | none | `LOCAL_ADMIN_USERNAME`, `LOCAL_ADMIN_PASSWORD_HASH` | Run `npm run setup-admin` to write the hash to `.env`. Without these, only directory (`getent`/`su`) logins work. |
| Session signing key | none — server refuses to start | `SESSION_SECRET` | `openssl rand -hex 32`. |
| BMC/iLO hostname suffix for hardware links | `-ilo` | `BMC_HOST_SUFFIX` (server, collectors), `VITE_BMC_HOST_SUFFIX` (UI, build time) | Set to `-bmc`, empty, or whatever your BMCs use. The collectors and the UI must agree. |
| Lab (research group or project) naming for job attribution | `<lab>-grp` | `LAB_GROUP_SUFFIX` | The parser is `^([^-]+)<suffix>$` on the user's primary group; the capture is the lab name. Groups that do not match are simply not attributed. If your labs cannot be derived this way, job usage still reports per user. |

## 2. Paths and file ownership

| Assumption | Default | Knob | Workaround |
| --- | --- | --- | --- |
| Log directory | `<repo>/data/logs` | `LOG_DIR` | Any writable path. The deployment example sets `/var/log/lsf-webmanage`. |
| Data directory (state, reports, caches) | `<repo>/data` | `DATA_DIR` | Move to local disk; do not put it on a clustered filesystem. |
| Session database | `$DATA_DIR/sessions.sqlite` | `SESSION_DB_DIR`, `SESSION_DB_NAME` | Must be local disk. |
| Files created by the service are chowned | none (skipped) | `FILE_OWNER`, `FILE_GROUP` | Leave both empty for service ownership. Supply only names the service may assign. |
| GPFS binaries | `/usr/lpp/mmfs/bin` | `GPFS_BIN_DIR` | Only used for GPFS health/start actions. |

## 3. LSF and GPFS

The [LSF guide](LSF-INTEGRATION.md) lists the required JSON and text queries. Supply PATH and LSF_ENVDIR directly to the service environment. Set a locale matching the command parsers. GPFS uses noninteractive sudo and GNU timeout. See [command mappings](BASH-INTEGRATION.md) for scope and privileges. Set `GPFS_ENABLED=true` only on clusters with Spectrum Scale and `GPU_ENABLED=true` only for GPU queries. See [feature selection](FEATURES.md).

## 4. Grafana / Zabbix metrics (the summary tiles)

The infrastructure summary reads Zabbix panels through Grafana. The tiles follow
the dashboard of the original deployment, so expect to map most fields. Every name it
sends is configurable:

| What | Knob |
| --- | --- |
| Grafana base URL, service token or password login | `GRAFANA_INFRA_ENABLED`, `GRAFANA_BASE_URL`, `GRAFANA_SERVICE_TOKEN` / `GRAFANA_USERNAME` / `GRAFANA_PASSWORD` |
| Org, Zabbix host filter, TLS skip | `GRAFANA_ORG_ID`, `GRAFANA_ACCESS_HOST`, `GRAFANA_INSECURE_SKIP_TLS_VERIFY` |
| Datasource names | `GRAFANA_ZABBIX_DATASOURCE_NAME`, `GRAFANA_ELASTICSEARCH_DATASOURCE_NAME` |
| Zabbix host groups queried | `GRAFANA_TOTAL_NODES_GROUP`, `GRAFANA_TOTAL_USERS_GROUP`, `GRAFANA_ACTIVE_USERS_GROUP`, `GRAFANA_PROTOCOL_NODES_GROUP` — set explicit filters matching your dashboard |
| Zabbix **item** names | `GRAFANA_RAM_ITEM` (default `check_ram`) and `GRAFANA_ITEM_MAP` (JSON), e.g. `{"totalNodes":"Servers","totalUsers":"Total users","runningJobs":"Running","totalRamTb":"check_ram"}` |

Key names for `GRAFANA_ITEM_MAP` are the summary fields in
`src/server/utils/infrastructureMetricsClient.js` (`totalNodes`, `totalUsers`,
`activeUsers`, `runningJobs`, `pendingJobs`, `suspendedJobs`, `cpuPct`,
`gpuPct`, `gpuMemPct`, `gpuRequestedPct`, `sharedUsedSlots`,
`serviceUsedSlots`, `gpfsWaiters`, `gpfsQuorumNodes`, `gpfsManagerNodes`,
`isilonNodes`, `isilonDownNodes`, `powerKw`, `totalRamTb`, `okProtocolNodes`,
`openHosts`, `closedAdmHosts`, `closedBusyHosts`, `closedFullHosts`,
`closedLimHosts`, `unavailableHosts`, `unreachableHosts`).

**Workaround:** if your Grafana does not expose a metric, map it to another
item, or inspect missing results before relying on the dashboard. Missing series render as `n/a`; the rest of the
console is unaffected. If your storage is not Isilon, point the `isilonNodes`
/ `isilonDownNodes` keys at your own storage metrics (the field names are kept
for API compatibility).

Set `GRAFANA_INFRA_ENABLED=false` to skip queries. Use HTTPS, a read-only credential and a datasource limited to the intended cluster. The optional Elasticsearch trend counts records from its configured source. Use a dedicated GPFS event source for meaningful results. Check the summary timestamp, errors and units against Grafana after changing a mapping.

## 5. Queue slots

`sharedUsedSlots` and `serviceUsedSlots` are summary fields. Map them to your metrics using `GRAFANA_ITEM_MAP`. If those categories do not describe your installation, adapt the labels in `src/components/operations/OperationsConsole.tsx`. LSF still provides the actual queue list.

## 6. Optional integrations

| Capability | Enable and verify |
| --- | --- |
| Automated reboot | [Tower workflow](MONITORING.md#tower-workflow). Grant the API token permission to launch the template and read its workflow jobs. Set a separate callback secret. Manual drains work without Tower. |
| Email and webhook transport | [Delivery settings](NOTIFICATIONS.md). Confirm routing and actual receipt. |
| Inbound monitoring | [Zabbix](ZABBIX.md). Choose node or central origin before testing. |
| Asset context | [Inventory](INVENTORY.md). Use an endpoint implementing the documented lookup contract. |
| Health and watts | [Hardware](HW-STATE.md) and [power](POWER.md). Configure each schedule and vendor independently. |
| CLI and collector credentials | [TUI](TUI-GUIDE.md). A shared token grants administrator access. Do not distribute it to ordinary users. |

## 7. Branding and regional settings

Set `VITE_APP_NAME`, `VITE_APP_SUBTITLE` and `VITE_BMC_HOST_SUFFIX` at build time. Review `index.html`, the manifest and icons in `public/favicon/` for static branding. See [theming](THEMING.md). Use an explicit service `TZ` if needed. Weekly reports use ISO weeks. Power file timestamps use UTC.
