# HTTP API reference

Paths are relative to the installation origin. Use JSON bodies with `Content-Type: application/json`. Most endpoints require the session cookie or the [TUI token](TUI-GUIDE.md). Exceptions are marked below. Requests from browsers must preserve the original Host and Origin. In production, use HTTPS and verify the certificate.

## Login and probes

| Method and path | Input and result |
| --- | --- |
| `POST /api/auth/login` | Public. Send `username` and `password` strings. On success retain the new `connect.sid` cookie. Bad credentials return 401. Repeated failures can return 429. |
| `GET /api/auth/check` | Public. Returns `authenticated` and, for a signed-in browser, `username` and `isLocalAdmin`. This checks sessions only. |
| `POST /api/auth/logout` | Destroys the session and clears the cookie. |
| `GET /api/health` | Public. Process status, running server `version`, uptime and timestamp. Compare `version` with the installed root package after rollout. |
| `GET /api/health/ready` | Public. 200 ready or 503 degraded. Inspect `checks.logsDir` and `checks.lsf`. Results are cached for ten seconds. |
| `GET /api/health/notifications` | Channel switches and notification statistics. |
| `GET /api/health/tower/callback/health` | Public route probe. Does not test Tower credentials. |
| `POST /api/health/tower/callback` | Requires `X-Callback-Token`. Returns 503 when `TOWER_ENABLED` is not true and 401 for a bad token. Callbacks are informational. Reopening requires controller confirmation. See [workflow payloads](MONITORING.md#tower-workflow). |

Use a private cookie jar. This Bash example requires curl and jq and prompts for the password without putting it in command arguments. Run later examples in the same shell before logging out.

```bash
base=http://127.0.0.1:3001
jar=$(mktemp)
trap 'rm -f "$jar"' EXIT
read -rs -p 'Admin password: ' password
printf '%s' "$password" | jq -Rs '{username:"admin",password:.}' |
  curl -fsS -c "$jar" -H 'Content-Type: application/json' --data-binary @- "$base/api/auth/login"
unset password
curl -fsS -b "$jar" "$base/api/auth/check"
curl -fsS -b "$jar" "$base/api/host-monitoring" | jq '.sessions'
```

## Hosts and commands

Disabled GPFS commands, GPU queries, power endpoints and explicit reboot requests without Tower return HTTP 503 after authentication. A disabled hardware read returns `enabled: false`. When hardware or power data is read-only (no complete vendor credentials with the bundled generator), `POST /api/hw-state/refresh` and `POST /api/power-usage/:hostname/refresh` return 503.

| Method and path | Input and result |
| --- | --- |
| `GET /api/features` | Authenticated [feature switches](FEATURES.md) as booleans. Keys are `hardware`, `hardwareRefresh`, `inventory`, `grafana`, `gpfs`, `gpu`, `tower` and `power`. |
| `GET /api/check-hosts` | Array of host status and slot counters. |
| `GET /api/check-gpu` | GPU status array. Allow for SSH latency. |
| `GET /api/check-queues` | Array of LSF queue summaries. |
| `GET /api/closed-hosts` | `hosts` with `hostname`, `running_jobs`, `reason` and monitoring fields. |
| `GET /api/host-jobs/:hostname` | `hostname`, `count` and running `jobs` including job ID, user, queue, name, state and start time. |
| `POST /api/requeue-host-jobs` | Send `{"hostname":"node001"}`. Includes running **and suspended** jobs. Inspect `success` and each job result. |
| `POST /api/execute` | One structured action or one supported command string. Response includes `success` and `output`. Inspect per-host messages even on HTTP 200. |

Read-only example:

```bash
curl -fsS -b "$jar" -H 'Content-Type: application/json' \
  -d '{"command":"check_closed_hosts --sort jobs"}' "$base/api/execute"
```

The following are alternative request bodies for a test host. Each changes scheduling. Username attribution comes from the authenticated identity.

```json
{"actionType":"CLOSE_HOSTS_STRUCTURED","payload":{"hosts":["node001"],"reason":"Scheduled maintenance"}}
```

```json
{"actionType":"MONITOR_HOST_STRUCTURED","payload":{"hosts":["node001"],"reason":"Inspect cooling","reboot":false,"openAfterReboot":false}}
```

```json
{"actionType":"OPEN_HOSTS_STRUCTURED","payload":{"hosts":["node001"]}}
```

Supply at least one explicit host, a nonempty reason for close and monitor, and JSON booleans for automation. Missing values return 400 before any host changes. Monitoring closes the host if needed. With reboot enabled, reopen defaults to true. Check for an existing session first. See [maintenance semantics](MONITORING.md).

The `command` form accepts `check_host_status node001`, `check_host node001`, `check_jobs -u all` (or a username), `check_closed_hosts` with optional `--sort name` or `--sort jobs`, `check_unavailable_hosts` and the [GPFS forms](BASH-INTEGRATION.md). Treat `No unavailable hosts found.` as an empty result.

## Monitoring and logs

| Method and path | Input and result |
| --- | --- |
| `GET /api/host-monitoring` | `availabilityMonitor` with interval in milliseconds, `monitoringManager` with stats and recent history, and `sessions`. A session includes host, status, jobCount, user, reason, shouldReboot and shouldOpen. |
| `POST /api/host-monitoring/start` | `{"interval":5}` in **minutes**. Returns `success:false` if already running. |
| `POST /api/host-monitoring/stop` | Stop availability scans only. |
| `POST /api/stop-host-monitoring` | `{"hostname":"node001","sessionId":"monitor_…"}` cancels the displayed session. A stale ID returns 409. Omit the ID only to target the current session. |
| `GET /api/logs/history` | Recent parsed action entries. |
| `GET /api/logs/errors` | Filter recent failures with `?limit=50&hours=24`. |
| `GET /api/logs/stream` | Server-sent events. A `history` event contains the latest 50 entries. Replace the displayed list on update. Also handles `keepalive` every 30 seconds and `error`. Event type is inside the JSON data. |

```bash
curl -NsS -b "$jar" "$base/api/logs/stream"
```

## Context and telemetry

| Method and path | Input and result |
| --- | --- |
| `GET /api/infrastructure/summary` | Grafana context. Inspect `enabled`, `available`, `partial`, `asOf`, `errors` and `summary`. |
| `GET /api/inventory-context/:hostname` | [Inventory](INVENTORY.md) flags, `context`, `linkUrl` and `error`. Check `found` before displaying a record. |
| `GET /api/hw-state` | [Hardware](HW-STATE.md) flags, timestamp, vendor results, summary counts and hosts. |
| `GET /api/hw-state/:hostname` | `found` and `host` for one normalized name. |
| `POST /api/hw-state/refresh` | Run a fleet collection and reload the cache. Disabled collection returns 503. |
| `GET /api/power-usage` | Latest fleet report, timestamp, source, count and hosts. |
| `GET /api/power-usage/:hostname` | Cached fleet row. 404 if absent. |
| `POST /api/power-usage/:hostname/refresh` | Run the single-host collector. See [power API](POWER.md) for credentials and null readings. |

The power endpoints also accept a Zabbix `X-API-Key` instead of a session when `ZABBIX_ENABLED=true`, limited to 100 calls per minute per key.

## Reports

Use ISO week identifiers such as `2026-W03` or calendar months such as `2026-01`. Omit an optional period to select the current period. Reads of cached aggregates can return 404 before generation.

| Method and path | Input and result |
| --- | --- |
| `GET /api/reports/available` | Cached periods, storage and monitoring information. |
| `GET /api/reports/info` | Collection and storage details. |
| `GET /api/reports/weekly/:period?` | Weekly user aggregate. |
| `GET /api/reports/monthly/:period?` | Monthly user aggregate. |
| `GET /api/reports/raw/:type/:filename` | Cached report. Example `/api/reports/raw/weekly/2026-W03`, without prefix or extension. |
| `POST /api/reports/generate` | `{"type":"current","force_refresh":true}` generates current user and host reports. Individual types are `weekly`, `monthly`, `weekly-hosts` and `monthly-hosts`. |
| `POST /api/reports/update-labs` | Refresh system group attribution. |
| `POST /api/reports/download` | Current CSV, e.g. `{"type":"weekly-hosts","scope":"all"}`. Choose a single report type and `top` or `all`. |
| `GET /api/reports/export/:reportType/:period/:format` | Cached weekly or monthly CSV. Example `/api/reports/export/weekly/2026-W03/csv?view=labs`. |

## Zabbix

Key administration requires local admin privileges, including a trusted TUI token. The other three routes require `X-API-Key` and an enabled integration. See [setup and rotation](ZABBIX.md).

| Method and path | Input and result |
| --- | --- |
| `POST /api/zabbix/keys` | Optional `label` and ISO `expiresAt`. Returns 201, the key once and `keyInfo`. |
| `GET /api/zabbix/keys` | Masked key records. |
| `DELETE /api/zabbix/keys/:id` | Revoke a stored key. Unknown ID returns 404. |
| `GET /api/zabbix/health` | Integration status and aggregate session counts. |
| `GET /api/zabbix/status/:host` | Monitoring state. No active session also returns 200. |
| `POST /api/zabbix/monitor` | Close a host and start tracking. Required `host` and `reason`. Optional `user`, `reboot` and `reopen`. Reboot defaults to the Tower switch. Reopen defaults to true after reboot. By default the request must come from the monitored host's own IP: 403 otherwise, 400 if the host does not resolve. Set `ZABBIX_REQUIRE_HOST_SELF=false` for a central sender ([source policy](ZABBIX.md#choose-the-source-policy)). |

## Errors and cleanup

HTTP 409 indicates conflicting maintenance settings or a reboot in progress. HTTP 503 can indicate that the service could not verify LSF status before closing. If monitoring fails to start after a close, the service leaves the host closed. Inspect LSF, active sessions and Tower before retrying or reopening manually.

Handle 400 as invalid input, 401 as missing or expired authentication, 403 as a denied request (key administration also returns 403 without a session), 404 as missing data or route, 429 as throttling, 500 as an execution failure and 503 as disabled or degraded service. Check the response body and logs before retrying any change. A client timeout can occur after the scheduler accepted the request.

```bash
curl -fsS -b "$jar" -X POST "$base/api/auth/logout"
rm -f "$jar"
trap - EXIT
```
