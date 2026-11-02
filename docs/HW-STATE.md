# HW State

Hardware health for every cluster host, collected from the three vendor
management appliances and surfaced in the **HW State** tab of the operations
console.

- **Tab:** left sidebar, directly below *Reports*
- **API:** `GET /api/hw-state`, `GET /api/hw-state/:hostname`, `POST /api/hw-state/refresh`
- **Collector:** `scripts/hw_state_report.py`
- **Cadence:** every 15 minutes via `src/server/utils/hwStateScheduler.js`

---

## Data flow

```
scripts/hw_state_report.py
  ├─ HPE OneView            GET /rest/server-hardware
  ├─ Dell OpenManage Ent.   GET /api/DeviceService/Devices
  ├─ Lenovo XClarity        GET /nodes
  ├─ cluster membership     scripts/lib/cluster_hosts.py -> /api/check-hosts (LSF)
  └─ asset enrichment       scripts/lib/cluster_hosts.py -> Inventory /api/integration/hosts
        ↓ writes data/hw-state/hw_state_YYYYMMDD_HHMMSS.json
src/server/utils/hwStateScheduler.js   15 min interval
src/server/utils/hwStateRefresh.js     execFile + single-flight guard
src/server/utils/hwStateStore.js       newest snapshot + TTL cache + live LSF status
src/server/api/routes/hwState.js       requireAuth
        ↓
src/hooks/useHwStateData.ts            lazy fetch, 5 min re-read
src/components/operations/HwStateSection.tsx
```

Only hosts that LSF reports as part of the cluster appear, and only if they are
**physical machines**. A cluster entry is kept when either:

1. a vendor manager reports it (being in OneView/OpenManage/XClarity means it is
   physical by definition), or
2. Inventory classifies it as `host_class = Physical`.

Everything else — `host_class = VM`, or no Inventory record at all — is dropped
and listed under `excluded_non_physical` in the snapshot, so the exclusion stays
auditable. VMs have no BMC and no hardware health, so including them would only
produce permanent false "unmanaged" rows.

Physical hosts that no vendor manager knows about *are* still listed, with health
`unmanaged` — that is a deliberate gap indicator. The NVIDIA DGX nodes are the
canonical example: real hardware with no HPE/Dell/Lenovo manager.

If Inventory is unavailable, classification degrades to rule 1 only: unmanaged
physical hosts are temporarily absent rather than wrongly listed, and the run
logs `WARNING Inventory unavailable: unmanaged-host detection is degraded`.

---

## Vendor endpoints and auth

| Vendor | Login | Inventory call |
|---|---|---|
| HPE OneView | `POST /rest/login-sessions` → `sessionID`; headers `auth`, `X-API-Version: 8400` | `GET /rest/server-hardware?start=&count=500` (paged) |
| Dell OpenManage Enterprise | `POST /api/SessionService/Sessions` → `X-Auth-Token` header | `GET /api/DeviceService/Devices?$top=500`, follow `@odata.nextLink` |
| Lenovo XClarity Administrator | `POST /sessions` → cookie jar + `X-Csrf-Token`; `DELETE /sessions/{id}` on exit | `GET /nodes?includeAttributes=…` |

All three appliances use self-signed certificates, so the collector uses an
unverified TLS context — matching `all_vendor_power_cpu_report.py`.

A failure in one vendor is recorded in the snapshot's `vendors` block and shown
as a "Partial data" banner in the UI; it does not fail the run. If *all three*
fail, no snapshot is written and the previous one stays in place.

## Status normalization

The three vendors disagree on vocabulary, so everything is mapped to a common set.

**`health`** — `ok` · `warning` · `critical` · `offline` · `unknown` · `unmanaged`

| Normalized | HPE `status` | Dell `Status` | Lenovo `overallHealthState` |
|---|---|---|---|
| `ok` | `OK` | `1000` | `Normal` |
| `warning` | `Warning` | `3000` | `Non-Critical`, `Warning`, `Minor` |
| `critical` | `Critical` | `4000` | `Critical`, `Major` |
| `offline` | `Disabled` | — | `Offline` |
| `unknown` | `Unknown` | `2000`, `5000` | `Unknown`, `Pending` |

**`power_state`** — `on` · `off` · `transitioning` · `unknown`
HPE `powerState`; Dell `PowerState` (`17`=on, `18`=off, `20`/`21`=transitioning);
Lenovo `powerStatus` (`8`=on, `5`/`18`=off, `9`=transitioning).

**`access`** — `online` · `offline` · `unmanaged` · `unknown`
HPE `state` (`Monitored`/`ProfileApplied`/… → online, `Unmanaged`/`Unsupported` → unmanaged);
Dell `ConnectionState` boolean; Lenovo `accessState`.

When two managers report the same host, the **more severe** health wins.

## BMC links

The BMC address comes from the vendor API itself:

- HPE — `mpHostInfo.mpHostName`, falling back to `mpIpAddresses[0].address`
- Dell — `DeviceManagement[0].NetworkAddress`, falling back to `DnsName`
- Lenovo — `mgmtProcIPaddress`

This is vendor-accurate. Note the older host-detail panel derives its BMC link by
appending `-ilo` to the hostname (`buildBmcUrl` in `OperationsConsole.tsx`),
which is only correct for HPE. HW State does not use that heuristic.

## Hostname normalization

`normalize_host()` (Python), `normalizeHwStateHostname()` (Node) and
`normalizePowerUsageHostname()` all lowercase, drop the domain, and strip a
trailing `-ilo`, so `node056.example.com`, `node056-ilo` and `node056` are the
same key across every layer.

---

## Configuration

`config.hardware` in `src/server/config/server.config.js`:

| Env var | Default | Purpose |
|---|---|---|
| `HW_STATE_ENABLED` | `false` | Master switch. The API returns a disabled payload when off. |
| `HW_STATE_REPORT_DIR` | `./data/hw-state` | Snapshot directory |
| `HW_STATE_GENERATOR_SCRIPT` | `./scripts/hw_state_report.py` | Collector path |
| `HW_STATE_GENERATOR_TIMEOUT_MS` | `300000` | Collector timeout |
| `HW_STATE_CACHE_TTL_MS` | `60000` | Snapshot re-read TTL |
| `HW_STATE_SCHEDULE_ENABLED` | `false` | Background polling |
| `HW_STATE_SCHEDULE_INTERVAL_MS` | `900000` | Poll cadence (15 min) |

Vendor credentials are shared with the power report and are **not** stored in the
repo. In production they live in the root-owned systemd drop-in
`/etc/systemd/system/lsf-webmanage.service.d/power-report.conf`:
`HPE_USER`/`HPE_PASS`, `DELL_USER`/`DELL_PASS`, `LXCA_USER`/`LXCA_PASS`,
plus `INVENTORY_INTEGRATION_TOKEN` for asset enrichment.

### Read-only service accounts

The collector only ever issues `GET` requests, so it must run as a read-only
user on each appliance:

| Vendor | Create | Role |
|---|---|---|
| HPE OneView | `POST /rest/users` | `Read only` |
| Dell OME | `POST /api/AccountService/Accounts` | Viewer |
| Lenovo XClarity | `POST /userAccounts` | read-only role group |

Rotate the corresponding `*_USER`/`*_PASS` values in the drop-in and restart the
service. Verify with one clean collector cycle (no `collection failed` lines).

---

## Operations

Check the last run:

```bash
grep -a "HW STATE\|hardware state" /var/log/lsf-webmanage/detailed.log | tail -20
```

A healthy cycle looks like:

```
Collecting HPE OneView hardware state...
Collecting Dell OpenManage hardware state...
Collecting Lenovo XClarity hardware state...
Cluster hosts=50 source=manage critical=1 ok=46 unknown=1 unmanaged=1 warning=1
SNAPSHOT_FILE .../hw_state_20260115_090000.json
```

Run it manually (add `--dry-run` to avoid writing a snapshot):

```bash
python3 scripts/hw_state_report.py --out-dir ./data/hw-state --dry-run
python3 scripts/hw_state_report.py --host node056        # single host
```

### Troubleshooting

| Symptom | Cause |
|---|---|
| `Missing required environment variable: HPE_USER` | Vendor credentials absent from the service environment |
| `WARNING <vendor> collection failed` | That appliance is unreachable or the account is invalid; other vendors still collect |
| `All vendor managers failed` | No snapshot written; the previous one is still served |
| `No hardware state snapshot available yet` | Collector has not completed a first run |
| Many hosts `unmanaged` | Hosts are in LSF but not onboarded into any vendor manager |
| A host is missing entirely | It is classified as a VM, or has no Inventory record. Check `excluded_non_physical` in the newest snapshot. |
| `WARNING Inventory enrichment batch failed` | Inventory token invalid/expired; rack, room and manufacturer go blank but health still works |

Inventory enrichment note: `/api/inventory` is a session-protected UI endpoint
and returns a `302` to token clients. The machine-facing endpoint is
`/api/integration/hosts`, which requires a `hostnames` parameter (it answers
`422` without one) and rejects URLs beyond roughly 2 KB. The collector therefore
queries in batches of `INVENTORY_BATCH_SIZE` (default 150).
