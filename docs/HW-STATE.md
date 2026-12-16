# HW State

Hardware health for eligible physical hosts, collected from configured vendor
management appliances and surfaced in the **HW State** tab of the operations
console.

- **Tab:** left sidebar, directly below *Reports*
- **API:** `GET /api/hw-state`, `GET /api/hw-state/:hostname`, `POST /api/hw-state/refresh`
- **Collector:** `scripts/hw_state_report.py`
- **Cadence:** when enabled, every 15 minutes by default via `src/server/utils/hwStateScheduler.js`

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
`unmanaged` — that is a deliberate gap indicator.

With Inventory off, only vendor-reported cluster hosts appear. If enabled Inventory is unavailable, unmanaged
physical hosts are temporarily absent rather than wrongly listed, and the run
logs `WARNING Inventory unavailable: unmanaged-host detection is degraded`.

---

## Vendor endpoints and auth

| Vendor | Login | Inventory call |
|---|---|---|
| HPE OneView | `POST /rest/login-sessions` → `sessionID`; headers `auth`, `X-API-Version: 8400` | `GET /rest/server-hardware?start=&count=500` (paged) |
| Dell OpenManage Enterprise | `POST /api/SessionService/Sessions` → `X-Auth-Token` header | `GET /api/DeviceService/Devices?$top=500`, follow `@odata.nextLink` |
| Lenovo XClarity Administrator | `POST /sessions` → cookie jar + `X-Csrf-Token`; `DELETE /sessions/{id}` on exit | `GET /nodes?includeAttributes=…` |

TLS verification is enabled by default. Install the relevant CA certificates.
Use `VENDOR_INSECURE_SKIP_TLS_VERIFY=true` only in isolated test environments.

A failure in one vendor is recorded in the snapshot's `vendors` block and shown
as a "Partial data" banner in the UI; it does not fail the run. If *all selected managers*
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

The host detail fallback constructs a DNS name using the build-time
`VITE_BMC_HOST_SUFFIX`. Set it to match your BMC naming scheme.

## Hostname normalization

`normalize_host()` (Python), `normalizeHwStateHostname()` (Node) and
`normalizePowerUsageHostname()` all lowercase, drop the domain, and strip a
trailing `BMC_HOST_SUFFIX` (default `-ilo`), so `node001.example.com`, `node001-ilo` and `node001` are the
same key across every layer.

---

## Configuration

See [single-vendor and read-only setups](FEATURES.md). Only managers with complete credentials participate. With no credentials and the bundled generator, the server reads existing snapshots and skips both automatic and manual collection.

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

Set `HW_STATE_ENABLED=true` for API access and `HW_STATE_SCHEDULE_ENABLED=true` for automatic collection. The default is `./data/hw-state`; the [service example](INSTALLATION.md#prepare-the-checkout) uses `/var/lib/lsf-webmanage/hw-state`. Set `LSF_WEBMANAGE_URL` and the privileged `TUI_CLIENT_TOKEN` for fleet queries. Supply HTTPS manager origins and read-only vendor credentials as described in [power collection](POWER.md). Keep secrets outside the checkout. Hardware collection authenticates to the appliances and reads inventory and health. Rotate credentials in the service environment, restart and verify a fresh snapshot.

## Operations

Check the last run:

```bash
grep -a -A6 "HW STATE REFRESH STDOUT" /var/log/lsf-webmanage/detailed.log | tail -20
```

A healthy cycle with all three managers enabled looks like this.

```
Collecting HPE OneView hardware state...
Collecting Dell OpenManage hardware state...
Collecting Lenovo XClarity hardware state...
Cluster hosts=50 source=manage critical=1 ok=46 unknown=1 unmanaged=1 warning=1
SNAPSHOT_FILE .../hw_state_20260115_090000.json
```

Run manually with service variables exported. Use a different directory for a single host to avoid replacing the fleet view.

```bash
python3 scripts/hw_state_report.py --out-dir ./data/hw-state --dry-run
python3 scripts/hw_state_report.py --host node001 --dry-run
```

### Troubleshooting

| Symptom | Cause |
|---|---|
| A vendor is missing from the snapshot | Its `BASE`, `USER` and `PASS` set is incomplete, so the collector skipped it |
| `WARNING <vendor> collection failed` | That appliance is unreachable or the account is invalid; other vendors still collect |
| `All vendor managers failed` | No snapshot written; the previous one is still served |
| `No hardware state snapshot available yet` | Collector has not completed a first run |
| Many hosts `unmanaged` | Hosts are in LSF but not onboarded into any vendor manager |
| A host is missing entirely | It is classified as a VM, or has no Inventory record. Check `excluded_non_physical` in the newest snapshot. |
| `WARNING Inventory enrichment batch failed` | Inventory token invalid/expired; rack, room and manufacturer go blank but health still works |

The optional [Inventory endpoint](INVENTORY.md) must support a comma-separated `hostnames` parameter. Reduce `INVENTORY_BATCH_SIZE` if a proxy rejects long URLs.
