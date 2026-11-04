# API Reference

## Overview

This document provides a complete reference for all API endpoints in the LSF-WebManage system. The API serves both the web interface and the Terminal User Interface (TUI), with a unified backend architecture.

## Base URL

**Base URL**: `http://localhost:3001/api`  
**Development**: `http://localhost:3001/api`

## Authentication

The API uses two authentication methods depending on the endpoint:

### 1. Session-Based Authentication

Used for web and TUI access.

**Implementation**: `express-session` with httpOnly cookies  
**Session Duration**: 24 hours with rolling refresh  
**Cookie Name**: `connect.sid`

**Authentication Flow**:
1. POST credentials to `/api/auth/login`
2. Server validates via LDAP or local admin
3. Session cookie set automatically
4. Cookie included in subsequent requests

### 2. API Key Authentication

Used for external integrations (Zabbix).

**Implementation**: Custom `X-API-Key` header  
**Configuration**: `config.zabbix.apiKey` in server config

**Header Format**:
```
X-API-Key: your-api-key-here
```

## Response Format

### Success Response
```json
{
  "success": true,
  "output": "Command output or data",
  "meta": {
    // Optional metadata
  }
}
```

### Error Response
```json
{
  "error": "Error message",
  "details": "Additional details (optional)",
  "status": "error_type"
}
```

---

## Authentication Endpoints

### POST /api/auth/login

Authenticate a user via LDAP or local admin credentials.

**Authentication**: None required (login endpoint)

**Request Body**:
```json
{
  "username": "admin",
  "password": "your-password"
}
```

**Success Response** (200):
```json
{
  "success": true,
  "username": "admin",
  "isLocalAdmin": false
}
```

Local admin logins return the same `success` flag with a `message` instead of
`username`/`isLocalAdmin`:

```json
{ "success": true, "message": "Local admin login successful" }
```

**Error Responses**:
- `400`: Missing username or password
- `401`: Invalid credentials (this includes users outside `ADMIN_GROUP`)

**Authentication Logic**:
1. Check local admin credentials first
2. If username matches local admin but password fails, skip LDAP
3. Otherwise, try LDAP authentication with group validation
4. Create session on success

### POST /api/auth/logout

End the current user session.

**Authentication**: Session required

**Response** (200):
```json
{
  "success": true
}
```

### GET /api/auth/check

Check current authentication status.

**Authentication**: None required

**Response (authenticated)** (200):
```json
{
  "authenticated": true,
  "username": "admin",
  "isLocalAdmin": false
}
```

**Response (not authenticated)** (200):
```json
{
  "authenticated": false
}
```

---

## Command Execution

### POST /api/execute

Execute system commands with unified processing for Web GUI and TUI.

**Authentication**: Session required

**Request Headers**:
```
Content-Type: application/json
x-client-type: tui
x-client-token: <TUI_CLIENT_TOKEN>  (both required for TUI auth)
```

**Request Body (Structured)** - Recommended:
```json
{
  "actionType": "OPEN_HOSTS_STRUCTURED",
  "payload": {
    "hosts": ["node800", "node801"],
    "username": "admin",
    "reason": "Maintenance complete"
  }
}
```

**Request Body (Legacy String)**:
```json
{
  "command": "monitor_host node800 \"admin\" \"GPU testing\""
}
```

**Supported Action Types**:

**OPEN_HOSTS_STRUCTURED**:
```json
{
  "actionType": "OPEN_HOSTS_STRUCTURED",
  "payload": {
    "hosts": ["node800", "node801"],  // Array of hostnames
    "username": "admin"             // User attribution
  }
}
```

**CLOSE_HOSTS_STRUCTURED**:
```json
{
  "actionType": "CLOSE_HOSTS_STRUCTURED",
  "payload": {
    "hosts": ["node800"],
    "username": "admin",
    "reason": "Scheduled maintenance"
  }
}
```

**MONITOR_HOST_STRUCTURED**:
```json
{
  "actionType": "MONITOR_HOST_STRUCTURED",
  "payload": {
    "hosts": ["node800", "node801"],
    "username": "admin",
    "reason": "GPU testing",
    "reboot": true
  }
}
```

**Supported Legacy Commands**:
- `check_closed_hosts [--sort {name|jobs}]`
- `check_unavailable_hosts`
- `check_host_status <hostname>`
- `manage_gpfs show_health <nodes>`
- `manage_gpfs resolve_event <eventId> <nodes>`
- `manage_gpfs start_gpfs <nodes>`

**Success Response** (200):
```json
{
  "success": true,
  "output": "Host node800 opened by admin\n..."
}
```

**Error Response** (400/500):
```json
{
  "error": "Error message describing what went wrong"
}
```

**Notes**:
- State-changing operations are logged with user attribution
- Notifications sent via configured channels (email/webhook)
- TUI clients automatically convert string commands to structured format
- Web and TUI monitor-host flows now use `MONITOR_HOST_STRUCTURED`; the legacy string form remains supported for compatibility.
- `check_unavailable_hosts` may return sentinel text (`No unavailable hosts found.`) when there are no matching hosts; the Check Host table normalizes this to an explicit empty state.
- Hostnames and usernames are validated server-side before shell-backed operations are built.

### POST /api/stop-host-monitoring

Cancel one active host-maintenance monitoring session. The host remains closed and any pending Tower callback wait is cleared; an already-started Tower job is not cancelled.

**Authentication**: Session required

```json
{ "hostname": "node800" }
```

**Success Response** (200):

```json
{ "success": true, "message": "Monitoring cancelled for host node800" }
```

---

## System Monitoring

### GET /api/check-gpu

Get GPU status across all GPU-enabled hosts via parallel SSH queries.

**Authentication**: Session required

**Success Response** (200):
```json
[
  {
    "host": "node800",
    "gpus": [
      {
        "gpu_id": "0",
        "utilization_percent": "95",
        "memory_used_mb": "8192",
        "memory_free_mb": "2048",
        "memory_total_mb": "10240"
      },
      {
        "gpu_id": "1",
        "utilization_percent": "0",
        "memory_used_mb": "0",
        "memory_free_mb": "10240",
        "memory_total_mb": "10240"
      }
    ]
  }
]
```

### GET /api/closed-hosts

Get administratively closed hosts enriched with maintenance-monitoring state.

**Authentication**: Session required

**Success Response** (200):
```json
{
  "hosts": [
    {
      "hostname": "node500",
      "status": "closed_Adm",
      "running_jobs": 1,
      "reason": "GPU update",
      "is_monitored": true,
      "monitoring_status": "active"
    }
  ]
}
```

### GET /api/host-jobs/:hostname

Get RUN jobs assigned to a specific host.

**Authentication**: Session required

**Notes**:
- Uses LSF host filtering (`bjobs -m <hostname>`) for host-specific job lookups instead of app-side `EXEC_HOST` parsing.
- This avoids false positives such as `node500` matching `node5001` and is more reliable for condensed LSF host encodings.

**Response**:
```json
{
  "hostname": "node500",
  "jobs": [
    {
      "jobid": "101",
      "user": "alice",
      "stat": "RUN",
      "queue": "gpu",
      "job_name": "training",
      "start_time": "2026-03-06 10:00"
    }
  ],
  "count": 1
}
```

### GET /api/inventory-context/:hostname

Get read-only asset metadata for the selected host from the Inventory service.

**Authentication**: Session required

**Notes**:
- This endpoint is additive only and does not affect operational commands.
- It proxies server-to-server to Inventory and returns a non-blocking unavailable state when Inventory is down or disabled.

**Success Response** (200):
```json
{
  "enabled": true,
  "available": true,
  "found": true,
  "error": null,
  "linkUrl": "https://inventory.example.com/?hostname=node056&focus_host=node056&lifecycle=all",
  "context": {
    "hostname": "node056.example.com",
    "shortHostname": "node056",
    "status": "OK",
    "rack": "R01",
    "rackPlace": "U-10",
    "manufacturer": "Dell",
    "modelName": "PowerEdge C6520",
    "serialNumber": "SN0000000",
    "archived": false
  }
}
```

### GET /api/hw-state

Hardware health for every cluster host, merged from HPE OneView, Dell OpenManage
Enterprise and Lenovo XClarity Administrator. See `docs/HW-STATE.md`.

**Authentication**: Session required

**Notes**:
- Served from the newest collector snapshot (refreshed every 15 minutes), not a live vendor call.
- Additive and non-blocking: returns a degraded payload rather than failing when a snapshot or LSF is unavailable.
- Returns `enabled: false` when `HW_STATE_ENABLED` is not set.

**Success Response** (200):
```json
{
  "enabled": true,
  "available": true,
  "generatedAt": "2026-01-15T09:00:00Z",
  "hostSource": "manage",
  "vendors": {
    "hpe": { "ok": true, "error": null, "count": 24 },
    "dell": { "ok": true, "error": null, "count": 20 },
    "lenovo": { "ok": true, "error": null, "count": 6 }
  },
  "summary": {
    "total": 50, "ok": 46, "warning": 1, "critical": 1,
    "offline": 0, "unknown": 1, "unmanaged": 1, "attention": 2
  },
  "hosts": [
    {
      "hostname": "node056",
      "vendor": "Dell",
      "health": "ok",
      "healthDetail": "OME status 1000",
      "powerState": "on",
      "access": "online",
      "model": "PowerEdge C6520",
      "serial": "SN0000000",
      "manufacturer": "Dell EMC",
      "rack": "R01",
      "rackPlace": "U-10",
      "room": "Data Center A",
      "bmcAddress": "192.0.2.90",
      "bmcUrl": "https://192.0.2.90",
      "lastSeen": "2026-01-15 03:30:08.566",
      "lsfStatus": "ok",
      "lsfRunningJobs": 12,
      "lsfMaxJobs": 48
    }
  ],
  "error": null
}
```

`health` is one of `ok`, `warning`, `critical`, `offline`, `unknown`, `unmanaged`.
`unmanaged` means the host is in LSF but is not reported by any vendor manager.

### GET /api/hw-state/:hostname

Hardware state for a single host. Accepts a short name, an FQDN, or an `-ilo` alias.

**Authentication**: Session required

**Success Response** (200):
```json
{ "enabled": true, "available": true, "found": true, "generatedAt": "2026-01-15T09:00:00Z", "host": { }, "error": null }
```

Returns `found: false` with `host: null` when the host is not in the snapshot.

### POST /api/hw-state/refresh

Force an immediate poll of all three vendor appliances, then return the refreshed
state. Concurrent callers share a single collector run.

**Authentication**: Session required

**Success Response** (200): `{ "success": true, ... }` (same body as `GET /api/hw-state`)

**Errors**: `503` when `HW_STATE_ENABLED` is false; `500` when the collector fails.

### GET /api/infrastructure/summary

Get the condensed Grafana-backed infrastructure summary used by the `Overview` page.

**Authentication**: Session required

**Notes**:
- This endpoint is read-only context for operators.
- It is cached server-side and can return partial or unavailable states without breaking the rest of the UI.
- It does not drive host actions or replace LSF-WebManage operational truth.

**Success Response** (200):
```json
{
  "enabled": true,
  "available": true,
  "partial": false,
  "asOf": "2026-01-15T09:00:00.000Z",
  "summary": {
    "capacity": {
      "totalNodes": 50,
      "totalUsers": 120,
      "activeUsers": 12,
      "totalRamTb": 12.8,
      "okProtocolNodes": 2
    },
    "jobs": {
      "running": 340,
      "pending": 25,
      "suspended": 3
    },
    "utilization": {
      "cpuPct": 61.5,
      "gpuPct": 48.2,
      "gpuMemPct": 55,
      "gpuRequestedPct": 22
    },
    "queues": {
      "sharedUsedSlots": 6,
      "serviceUsedSlots": 2
    },
    "storage": {
      "gpfsWaiters": 0,
      "gpfsQuorumNodes": 2,
      "gpfsManagerNodes": 1,
      "isilonNodes": 3,
      "isilonDownNodes": 0
    },
    "facility": {
      "powerKw": 24
    },
    "availability": {
      "open": 40,
      "closedAdm": 0,
      "closedBusy": 3,
      "closedFull": 2,
      "closedLim": 0,
      "unavailable": 1,
      "unreachable": 0
    },
    "trends": {
      "gpfsClientLogEvents15m": 8
    }
  },
  "errors": [],
  "source": {
    "provider": "grafana",
    "orgId": 1
  }
}
```

### GET /api/check-hosts

Get comprehensive host status including job utilization.

**Authentication**: Session required

**Success Response** (200):
```json
[
  {
    "hostname": "node800",
    "status": "ok",
    "maxJobs": 52,
    "runningJobs": 48,
    "utilization": 92.3
  }
]
```

### GET /api/power-usage

Get latest cluster power usage per host from the generated power report CSV.

**Authentication**: Session required

**Success Response** (200):
```json
{
  "success": true,
  "generated_at": "20260115_090000",
  "source_file": "/var/log/lsf-webmanage/reports/all_vendor_power_cpu_report_20260115_090000.csv",
  "count": 48,
  "hosts": [
    { "hostname": "node056", "power_w": 316.0 },
    { "hostname": "node057", "power_w": 316.0 }
  ]
}
```

**Error Responses**:
- `404`: No power report file found in `POWER_REPORT_DIR`
- `500`: Failed to read or parse report file

### GET /api/power-usage/:hostname

Get latest power usage for one host.

**Authentication**: Session required

**Path Parameters**:
- `hostname`: Short host name (e.g. `node056`) or FQDN (normalized server-side)

**Query Parameters**:
- `live=true` (or `refresh=true`): trigger an on-demand report refresh before resolving the host value

Notes:
- `power_w` can be `null` when a host is known but vendor power data is temporarily unavailable.

**Success Response** (200):
```json
{
  "success": true,
  "generated_at": "20260115_090000",
  "source_file": "/var/log/lsf-webmanage/reports/all_vendor_power_cpu_report_20260115_090000.csv",
  "refreshed": true,
  "hostname": "node056",
  "power_w": 316.0
}
```

**Error Responses**:
- `404`: No power report file found in `POWER_REPORT_DIR`
- `404`: Host not found in latest report
- `500`: Failed to read/parse report or failed live refresh execution

### GET /api/host-monitoring

Get status of background host availability monitoring.

**Authentication**: Session required

**Success Response** (200):
```json
{
  "running": true,
  "interval": 300000,
  "lastCheck": "2026-01-15T14:30:00.000Z"
}
```

### POST /api/host-monitoring/start

Start background host availability monitoring.

**Authentication**: Session required

**Request Body**:
```json
{
  "interval": 10  // Minutes (optional, default: 5)
}
```

**Success Response** (200):
```json
{
  "success": true,
  "message": "Host monitoring started",
  "interval": 600000
}
```

### POST /api/host-monitoring/stop

Stop background host availability monitoring.

**Authentication**: Session required

**Success Response** (200):
```json
{
  "success": true,
  "message": "Host monitoring stopped"
}
```

---

## Logs & History

### GET /api/logs/stream

Real-time log streaming via Server-Sent Events (SSE).

**Authentication**: Session required

**Response**: SSE stream with events:

**History Event**:
```
data: {"type":"history","entries":[...]}
```

**Keepalive Event** (every 30 seconds):
```
data: {"type":"keepalive","timestamp":"2026-01-15T14:30:00.000Z"}
```

**Error Event**:
```
data: {"type":"error","message":"Error message"}
```

**Connection Management**:
- Sends last 50 log entries on connect
- Watches log file for changes
- 30-second keepalive pings
- Automatic cleanup on disconnect

### GET /api/logs/history

Get recent log entries (non-streaming).

**Authentication**: Session required

**Success Response** (200):
```json
[
  {
    "timestamp": "2026-01-15T14:30:00.000Z",
    "host": "node800",
    "action": "open_hosts",
    "user": "admin",
    "result": "SUCCESS - Host opened"
  }
]
```

### GET /api/logs/errors

Get recent error logs for external monitoring.

**Authentication**: Session (or trusted TUI client)

**Query Parameters**:
- `limit`: Number of errors to return (default: 50)
- `hours`: Time window in hours (default: 24)

**Success Response** (200):
```json
{
  "timestamp": "2026-01-15T14:30:00.000Z",
  "server": "lsf-webmanage",
  "error_count": 3,
  "time_range_hours": 24,
  "errors": [
    {
      "timestamp": "2026-01-15T14:00:00.000Z",
      "host": "node800",
      "action": "close_hosts",
      "user": "admin",
      "error": "ERROR - Connection timeout",
      "severity": "error"
    }
  ]
}
```

---

## Additional endpoints

Other mounted endpoints not detailed above. All require a session unless noted.

- `GET /api/check-queues` — queue status table
- `POST /api/requeue-host-jobs` — requeue running/pending jobs on a host
- `POST /api/host-monitoring/start`, `/stop` — availability monitor control
- `GET /api/hw-state`, `/api/hw-state/:hostname`, `POST /api/hw-state/refresh`
- `GET /api/power-usage`, `/api/power-usage/:hostname`
- `POST /api/reports/generate`, `/api/reports/update-labs`, `/api/reports/download`
- `GET /api/health/notifications` — notification stats (session required)
- `GET /api/health/ready` — readiness probe (public)

## Reports & Analytics

All report endpoints require a session (or a trusted TUI client); `/api/reports/test` is the only public one.

### GET /api/reports/test

Simple test endpoint to verify reports router.

**Response** (200):
```json
{
  "message": "Reports router is working!",
  "timestamp": "2026-01-15T14:30:00.000Z"
}
```

### GET /api/reports/weekly/:period?

Get weekly usage report.

**Path Parameters**:
- `period`: Week identifier (format: `YYYY-WNN`, e.g., `2025-W03`)
  - Omit for current week

**Query Parameters**:
- `force_refresh`: Set to `true` to bypass cache

**Success Response** (200):
```json
{
  "success": true,
  "report": {
    "period": "2025-W03",
    "startDate": "2025-01-13",
    "endDate": "2025-01-19",
    "userStats": [
      {
        "username": "jdoe",
        "lab": "Physics",
        "totalJobs": 245,
        "cpuHours": 1234.5,
        "averageJobRuntime": 5.03
      }
    ],
    "labStats": [
      {
        "lab": "Physics",
        "totalJobs": 450,
        "cpuHours": 2300.5,
        "users": 5
      }
    ],
    "generatedAt": "2026-01-15T14:30:00.000Z"
  },
  "meta": {
    "requested_period": "2025-W03",
    "generated_at": "2026-01-15T14:30:00.000Z",
    "cached": true
  }
}
```

### GET /api/reports/monthly/:period?

Get monthly usage report.

**Path Parameters**:
- `period`: Month identifier (format: `YYYY-MM`, e.g., `2025-01`)
  - Omit for current month

**Query Parameters**:
- `force_refresh`: Set to `true` to bypass cache

**Response**: Similar structure to weekly reports

### GET /api/reports/available

Get list of available report periods.

**Success Response** (200):
```json
{
  "success": true,
  "available": {
    "weekly": ["2025-W01", "2025-W02", "2025-W03"],
    "monthly": ["2024-12", "2025-01"]
  },
  "storage": {
    "snapshots": 1234,
    "weeklyReports": 12,
    "monthlyReports": 3,
    "totalSize": "45.2 MB"
  }
}
```

### POST /api/reports/generate

Generate new reports on demand.

**Request Body**:
```json
{
  "type": "current",  // "current" | "weekly" | "monthly" | "weekly-hosts" | "monthly-hosts"
  "force_refresh": true  // Optional, default: false
}
```

**Success Response** (200):
```json
{
  "success": true,
  "message": "Reports generated successfully",
  "reports": {
    "weekly": {...},
    "monthly": {...}
  }
}
```

### GET /api/reports/info

Get report system metadata and statistics.

**Success Response** (200):
```json
{
  "monitoring": {
    "enabled": true,
    "interval": 900000,
    "lastSnapshot": "2026-01-15T14:15:00.000Z"
  },
  "storage": {
    "snapshots": 1234,
    "weeklyReports": 12,
    "monthlyReports": 3
  },
  "labCache": {
    "enabled": true,
    "lastUpdate": "2026-01-15T00:00:00.000Z",
    "entries": 25
  }
}
```

### GET /api/reports/raw/:type/:filename

Get raw cached report JSON file.

**Path Parameters**:
- `type`: Report type (`weekly` | `monthly`)
- `filename`: Report filename (e.g., `2025-W03.json`)

**Success Response** (200): Raw JSON file content

### GET /api/reports/export/:reportType/:period/csv

Export report as CSV for Excel.

**Path Parameters**:
- `reportType`: `weekly` | `monthly`
- `period`: Period identifier (e.g., `2025-W03` or `2025-01`)

**Query Parameters**:
- `view`: `users` | `labs` (default: comprehensive view)

**Success Response** (200): CSV file download

**CSV Headers**:
- Users view: `Username,Lab,Total Jobs,CPU Hours,Avg Runtime`
- Labs view: `Lab,Total Jobs,CPU Hours,Users`

---

## Zabbix Integration

Monitoring endpoints require API key authentication. Admin key management endpoints require a local admin session.

**Authentication Header**:
```
X-API-Key: your-zabbix-api-key
```

### POST /api/zabbix/keys

Generate a new API key (local admin only).

**Authentication**: Local admin session required

**Request Body (optional)**:
```json
{
  "label": "zabbix-prod",
  "expiresAt": "2026-12-31T00:00:00.000Z"
}
```

**Success Response** (201):
```json
{
  "success": true,
  "key": "generated-key-here",
  "keyInfo": {
    "id": "uuid",
    "label": "zabbix-prod",
    "createdAt": "2026-02-01T12:00:00.000Z",
    "expiresAt": "2026-12-31T00:00:00.000Z"
  }
}
```

### GET /api/zabbix/keys

List existing API keys (masked) (local admin only).

**Authentication**: Local admin session required

**Success Response** (200):
```json
{
  "success": true,
  "keys": [
    {
      "id": "uuid",
      "key": "abcd...1234",
      "label": "zabbix-prod",
      "createdAt": "2026-02-01T12:00:00.000Z",
      "expiresAt": "2026-12-31T00:00:00.000Z"
    }
  ]
}
```

### POST /api/zabbix/monitor

Trigger host monitoring and optional reboot from Zabbix.

**Authentication**: API Key required

**Request Body**:
```json
{
  "host": "node132",
  "reason": "Zabbix alert: High temperature detected",
  "reboot": true,     // Optional, default: true (from config)
  "reopen": true,     // Optional, default: true (from config)
  "user": "zabbix"    // Optional, default: "zabbix" (from config)
}
```

**Success Response** (200):
```json
{
  "success": true,
  "message": "Monitoring started for host node132 with reboot enabled",
  "sessionId": "monitor_1698765432_abc123",
  "host": "node132",
  "status": "monitoring_started",
  "reboot": true,
  "reopen": true,
  "duration_ms": 245
}
```

**Error Responses**:
- `400`: Missing or invalid required fields
- `401`: Missing API key
- `403`: Invalid API key
- `500`: Failed to start monitoring

**Process Flow**:
1. Close the host with provided reason
2. Start monitoring session
3. Monitor running jobs every 60 seconds
4. When jobs reach 0:
   - If `reboot: true`, trigger Tower automation
   - Wait for Tower callback and LSF initialization
   - Reopen host if `reopen: true`
5. If `reboot: false`, notify and keep closed for manual maintenance

### Structured Monitor Payload (`POST /api/execute`)

The shared web/TUI monitor action supports an additional `openAfterReboot` flag:

```json
{
  "actionType": "MONITOR_HOST_STRUCTURED",
  "payload": {
    "hosts": ["node132"],
    "username": "admin",
    "reason": "GPU driver update",
    "reboot": true,
    "openAfterReboot": false
  }
}
```

- `openAfterReboot` defaults to `true` when omitted.
- It only matters when `reboot` is `true`.
- Set `openAfterReboot: false` to reboot the host and keep it closed for continued maintenance.

### GET /api/zabbix/status/:host

Check monitoring status for a specific host.

**Authentication**: API Key required

**Path Parameters**:
- `host`: Hostname to check

**Success Response (monitoring active)** (200):
```json
{
  "success": true,
  "host": "node132",
  "monitoring": {
    "active": true,
    "sessionId": "monitor_1698765432_abc123",
    "startTime": "2026-01-15T14:00:00.000Z",
    "lastCheckTime": "2026-01-15T14:05:00.000Z",
    "jobCount": 3,
    "status": "active",
    "shouldReboot": true,
    "shouldReopen": true,
    "user": "zabbix",
    "reason": "Zabbix alert"
  }
}
```

**Response (no monitoring)** (200):
```json
{
  "success": true,
  "host": "node132",
  "monitoring": {
    "active": false,
    "message": "No active monitoring session for host node132"
  }
}
```

### GET /api/zabbix/health

Health check for Zabbix integration.

**Authentication**: API Key required

**Success Response** (200):
```json
{
  "success": true,
  "service": "zabbix-integration",
  "status": "operational",
  "timestamp": "2026-01-15T14:30:00.000Z",
  "stats": {
    "activeSessions": 1,
    "completedSessions": 42,
    "failedSessions": 2,
    "totalSessions": 45
  }
}
```

---

## Health Endpoints

### GET /api/health

System health check (public).

**Authentication**: None required

**Success Response** (200):
```json
{
  "status": "ok",
  "uptime": 123456,
  "timestamp": "2026-01-15T14:30:00.000Z"
}
```

### POST /api/health/tower/callback

Tower automation callback endpoint (internal).

**Authentication**: `?token=` matching `TOWER_CALLBACK_TOKEN`, plus application/JSON

**Request Body**:
```json
{
  "host": "node132.example.com",
  "changed": true,
  "elapsed": 184,
  "rebooted": true,
  "failed": false,
  "tower_JOBID": 12345
}
```

**Success Response** (200):
```json
{
  "message": "Callback received successfully",
  "job_id": 12345,
  "target_host": "node132",
  "status": "rebooted",
  "rebooted": true,
  "timestamp": "2026-01-15T14:30:00.000Z"
}
```

**Notes**:
- Called by Ansible Tower after reboot completion
- Schedules host reopening after LSF initialization delay (default: 6 minutes, configurable)
- Monitoring waits until the configured timeout (`MONITORING_TIMEOUT_MS`, default 14 days)
- Legacy callback payloads with `status` / `workflow_job` are still accepted

---

## Rate Limiting

### API Key Endpoints
- **Limit**: 100 requests per minute per API key
- **Response on limit exceeded** (429):
```json
{
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. Max 100 requests per minute."
}
```

### Session Endpoints
- No explicit rate limiting currently
- Future enhancement planned

---

## Error Codes

| Code | Meaning | Common Causes |
|------|---------|---------------|
| 400 | Bad Request | Missing required fields, invalid format |
| 401 | Unauthorized | Invalid credentials, session expired |
| 403 | Forbidden | Not in required group, insufficient permissions |
| 404 | Not Found | Invalid endpoint or resource |
| 429 | Too Many Requests | Rate limit exceeded |
| 500 | Internal Server Error | Command execution failed, system error |

---

## Code Examples

### JavaScript/Fetch (Web)

```javascript
// Login
const response = await fetch('/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include',  // Important for session cookies
  body: JSON.stringify({
    username: 'admin',
    password: 'password'
  })
});

// Execute command (structured)
const result = await fetch('/api/execute', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include',
  body: JSON.stringify({
    actionType: 'OPEN_HOSTS_STRUCTURED',
    payload: {
      hosts: ['node800'],
      username: 'admin'
    }
  })
});

// Start monitoring (structured)
await fetch('/api/execute', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'include',
  body: JSON.stringify({
    actionType: 'MONITOR_HOST_STRUCTURED',
    payload: {
      hosts: ['node800'],
      username: 'admin',
      reason: 'GPU testing',
      reboot: true
    }
  })
});

// Stream logs (SSE)
const eventSource = new EventSource('/api/logs/stream');
eventSource.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Log event:', data);
};
```

### cURL (Command Line)

```bash
# Login and save session
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -c cookies.txt \
  -d '{"username":"admin","password":"..."}'

# Execute command with session
curl -X POST http://localhost:3001/api/execute \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{"actionType":"OPEN_HOSTS_STRUCTURED","payload":{"hosts":["node800"],"username":"admin"}}'

# Start monitoring with session
curl -X POST http://localhost:3001/api/execute \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{"actionType":"MONITOR_HOST_STRUCTURED","payload":{"hosts":["node800"],"username":"admin","reason":"GPU testing","reboot":true}}'

# Zabbix integration (API key)
curl -X POST http://localhost:3001/api/zabbix/monitor \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key" \
  -d '{"host":"node132","reason":"Zabbix alert","reboot":true,"reopen":true}'

# Get weekly report (session cookie required)
curl http://localhost:3001/api/reports/weekly/2025-W03

# Stream logs
curl -N http://localhost:3001/api/logs/stream -b cookies.txt
```

### Python (Requests)

```python
import requests

# Login
session = requests.Session()
response = session.post('http://localhost:3001/api/auth/login',
    json={'username': 'admin', 'password': '...'})

# Execute command
response = session.post('http://localhost:3001/api/execute',
    json={
        'actionType': 'CLOSE_HOSTS_STRUCTURED',
        'payload': {
            'hosts': ['node800'],
            'username': 'admin',
            'reason': 'Maintenance'
        }
    })
print(response.json())

# Zabbix integration
headers = {'X-API-Key': 'your-api-key'}
response = requests.post('http://localhost:3001/api/zabbix/monitor',
    headers=headers,
    json={'host': 'node132', 'reason': 'High temp', 'reboot': True, 'reopen': True})
print(response.json())
```

---

## WebSocket vs SSE

This API uses **Server-Sent Events (SSE)** for real-time updates, not WebSockets.

**Why SSE?**
- Simpler implementation (no additional server required)
- Native browser support
- Built-in reconnection logic
- Sufficient for one-way server-to-client communication
- Better for HTTP/2 multiplexing

**SSE Endpoints**:
- `/api/logs/stream` - Real-time log streaming

---

## LSF Command Utilities

### Overview

The `lsfCommands.js` utility module provides optimized, JSON-based wrappers for LSF commands. These functions should be used instead of direct shell command execution for better reliability and performance.

**Location**: `src/server/utils/lsfCommands.js`

### Key Features

- ✅ **JSON Output**: Reliable parsing using LSF 10.1.0.14+ native JSON support
- ✅ **Resource Filtering**: Use `-R` flag for server-side filtering
- ✅ **Batch Queries**: Query multiple hosts in one call
- ✅ **Type Safety**: Structured objects instead of text parsing
- ✅ **Error Handling**: Comprehensive error messages

### Available Functions

#### `queryBhosts(options)`
Low-level bhosts query with full control over options.

```javascript
const result = await queryBhosts({
  hosts: 'node072',  // string, array, or null for all
  fields: ['HOST_NAME', 'STATUS', 'RUN', 'MAX'],
  resourceReq: 'status==ok',  // LSF resource expression
  useJson: true,
  detailed: false,
  gpu: false
});
```

#### `getHostStatus(hostname)`
Get status of a single host (optimized for monitoring).

```javascript
const status = await getHostStatus('node072');
// Returns: { hostname, status, running, max, njobs, utilization }
```

#### `getAllHostsStatus(options)`
Get all hosts or filter by status.

```javascript
const closedHosts = await getAllHostsStatus({ 
  statusFilter: 'closed_Adm',
  includeUtilization: true 
});
```

#### `getGpuHosts()`
Get all GPU hosts with allocation information.

```javascript
const gpuHosts = await getGpuHosts();
// Returns: [{ hostname, status, ngpus, ngpus_alloc, ... }]
```

#### `findHosts(criteria)`
Find hosts matching specific criteria.

```javascript
const emptyClosedHosts = await findHosts({
  status: 'closed_Adm',
  isEmpty: true
});
```

#### `isHostOnline(hostname)`
Check if host is responding to LSF commands.

```javascript
const online = await isHostOnline('node072');
// Returns: boolean
```

#### `getHostDetails(hostname)`
Get detailed information including admin comments.

```javascript
const details = await getHostDetails('node072');
// Returns: full text output from bhosts -l
```

#### `getHostMemoryInfo(hosts)`
Get memory information for hosts.

```javascript
const memInfo = await getHostMemoryInfo(['node072', 'node073']);
// Returns: [{ hostname, total_mem, available_mem, ... }]
```

#### `getUserJobStats()`
Get aggregated job statistics by user.

```javascript
const stats = await getUserJobStats();
// Returns: { username: { total, running, pending }, ... }
console.log(`User alice: ${stats.alice.running} running jobs`);
```

#### `getUserJobs(username, options)`
Get jobs for a specific user.

```javascript
const jobs = await getUserJobs('alice', { state: 'run' });
// Returns: [{ jobid, user, stat, queue, job_name, ... }]
```

#### `queryBjobs(options)`
Low-level bjobs query with full control.

```javascript
const result = await queryBjobs({
  fields: ['user', 'stat', 'jobid'],
  user: 'all',
  state: 'run',
  useJson: true
});
```

#### `adminOpenHost(hosts, comment)`
Open a host (make it available for scheduling).

```javascript
await adminOpenHost('node072');
await adminOpenHost(['node072', 'node073'], 'Maintenance complete');
```

#### `adminCloseHost(hosts, reason, user)`
Close a host (make it unavailable for scheduling).

```javascript
await adminCloseHost('node072', 'Hardware upgrade', 'admin');
```

### Best Practices

1. **Use utility functions instead of shell commands**
   ```javascript
   // ❌ Bad
   const output = await executeShellCommand(`bhosts -w ${host}`);
   
   // ✅ Good
   const status = await getHostStatus(host);
   ```

2. **Batch queries for multiple hosts**
   ```javascript
   // ❌ Bad
   for (const host of hosts) {
     const status = await getHostStatus(host);
   }
   
   // ✅ Good
   const statuses = await queryBhosts({ hosts: hosts.join(' ') });
   ```

3. **Use resource filtering**
   ```javascript
   // ❌ Bad: Get all hosts then filter in JavaScript
   const all = await getAllHostsStatus();
   const closed = all.filter(h => h.status === 'closed_Adm');
   
   // ✅ Good: Let LSF do the filtering
   const closed = await getAllHostsStatus({ statusFilter: 'closed_Adm' });
   ```

### Documentation

See [LSF Integration Guide](./LSF-INTEGRATION.md) for LSF command usage and examples.

---

## Versioning

Currently, the API does not use explicit versioning. The API is versioned implicitly through:
- Feature flags in configuration
- Backward-compatible changes only
- Deprecation warnings for old endpoints

**Future**: May adopt `/api/v1/` prefix when breaking changes are introduced.

---

## Security Considerations

### Data Sanitization
- All user inputs sanitized before shell execution
- Special characters escaped in reasons and usernames
- Command injection protection via parameterized execution

### HTTPS
- Production deployment uses HTTPS
- SSL certificates in `cert/` directory
- All session cookies have `secure` flag in production

### Sensitive Data
- Passwords never stored or logged
- Tokens in environment variables
- API keys rotatable via configuration

### Session Management
- 24-hour timeout with rolling refresh
- Automatic cleanup of expired sessions
- httpOnly cookies prevent XSS access

---

**Last Updated**: February 2026  
**API Version**: 1.3
