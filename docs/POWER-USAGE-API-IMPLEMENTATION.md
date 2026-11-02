# Power Usage API Implementation Guide (Manage)

## Goal

Implement production-ready API endpoints in Manage that expose **per-host power usage** for the cluster.

The UI/consumers need short hostnames only (for example `node056`, not FQDN).

CPU utilization is out of scope for this task.

---

## Required API Contract

### 1) Get all hosts power

`GET /api/power-usage`

Auth: session required (same pattern as `/api/check-hosts`).

Response (200):

```json
{
  "success": true,
  "generated_at": "20260115_090000",
  "source_file": "/path/to/all_vendor_power_cpu_report_20260115_090000.csv",
  "count": 48,
  "hosts": [
    { "hostname": "node056", "power_w": 312.0 },
    { "hostname": "node057", "power_w": 316.0 }
  ]
}
```

Notes:
- `hostname` must be short name, lowercase.
- `power_w` numeric (float or int).

### 2) Get one host power

`GET /api/power-usage/:hostname`

Auth: session required.

Accept both short host and FQDN in path, normalize internally.

Response (200):

```json
{
  "success": true,
  "generated_at": "20260115_090000",
  "source_file": "/path/to/all_vendor_power_cpu_report_20260115_090000.csv",
  "hostname": "node056",
  "power_w": 312.0
}
```

Errors:
- `404` when no report exists.
- `404` when host not found in latest report.
- `500` for parse/read failures.

---

## Source Data Format

The API consumes the latest generated CSV named like:

- `all_vendor_power_cpu_report_YYYYMMDD_HHMMSS.csv`

Required CSV header for this scope:

```csv
host,power_w
```

Example rows:

```csv
node056,312.0
node057,316.0
```

---

## Hostname Normalization Rules

Apply this normalization everywhere before matching or returning:

1. Trim whitespace.
2. Lowercase.
3. Keep only segment before first dot (`.`).
4. Remove trailing `-ilo` if present.

Examples:
- `node056-ilo.example.com` -> `node056`
- `node127.example.com` -> `node127`
- `node130` -> `node130`

---

## Implementation Plan

### A) Config

Add server config entry:

- `powerUsage.reportDir`
- Env override: `POWER_REPORT_DIR`

Do not hardcode local developer paths in production.

### B) Storage/Parser utility

Create a utility module (for example `src/server/utils/powerUsageStore.js`) that:

1. Finds latest matching CSV in `reportDir`.
2. Reads/parses CSV.
3. Validates required columns: `host`, `power_w`.
4. Normalizes hostname.
5. Returns deduplicated host map/list.

Recommended function:

```js
getLatestPowerUsage({ reportDir })
```

Return structure:

```js
{
  sourceFile: string | null,
  generatedAt: string | null,
  hosts: [{ hostname: string, power_w: number | null }]
}
```

### C) Routes

Add endpoints under existing API router (`commands` routes are acceptable):

- `GET /api/power-usage`
- `GET /api/power-usage/:hostname`

Both should call the utility only (thin controller logic).

### D) Logging/Error handling

- Use existing logger utilities for server-side errors.
- Return clean API errors to client without stack traces.

---

## Performance and Reliability Requirements

1. Prefer loading/parsing on each request initially (simple and safe).
2. If request volume grows, add short in-memory cache (for example 15-30s) keyed by latest file mtime.
3. Must tolerate empty report files and malformed lines without crashing process.
4. Ignore invalid rows rather than failing entire request (unless header is invalid).

---

## Security Requirements

1. Session auth required on both endpoints.
2. No credentials/tokens in this endpoint.
3. Do not expose arbitrary filesystem browsing; only read under configured report directory.
4. Reject path traversal vectors (no user-provided file paths in API).

---

## Test Cases (minimum)

1. **Happy path list**: valid latest CSV -> returns 200 and non-empty `hosts`.
2. **Happy path single**: existing host -> returns 200 with single record.
3. **Normalize param**: query using FQDN/`-ilo` -> still matches short host.
4. **No file**: empty directory -> 404.
5. **Host missing**: unknown host -> 404.
6. **Bad header**: missing `host` or `power_w` -> 500 with clear error.
7. **Auth**: unauthenticated request blocked.

---

## Acceptance Criteria

Implementation is complete when all are true:

1. `/api/power-usage` returns all hosts as short names with `power_w`.
2. `/api/power-usage/:hostname` works for short and FQDN input.
3. Endpoint behavior is documented in API docs.
4. Config uses `POWER_REPORT_DIR` (no dev path hardcoding).
5. Basic tests added and passing.

---

## Suggested Follow-ups (not required for first merge)

1. Add endpoint freshness metadata (`report_age_seconds`).
2. Add filter query support (`?hosts=node056,node057`).
3. Add optional `include_zero_power=true/false` query.
4. Add scheduled health check alert when report file is stale.
