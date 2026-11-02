# Monitoring Systems

## Overview

LSF-WebManage includes two complementary monitoring systems:

1. **Host Availability Monitoring** - Background service monitoring cluster-wide host health
2. **Host Maintenance Monitoring** - Per-host monitoring for maintenance operations with optional automated reboots

Both systems integrate with the notification system to provide real-time alerts and status updates.

---

## Host Availability Monitoring

### Purpose

Continuously monitors the cluster for hosts becoming unavailable or available again, providing automatic notifications when status changes occur.

### Implementation

**Location**: `src/server/utils/hostMonitor.js`

**Key Features**:
- Configurable check interval (default: 5 minutes)
- Automatic detection of status changes
- Only notifies on state transitions (not repeated for unchanged status)
- Starts automatically on server startup
- Can be controlled via API endpoints

### Configuration

```javascript
// In server.config.js (implicit - uses system defaults)
{
  defaultInterval: 300000,  // 5 minutes
  autoStart: true
}
```

### How It Works

1. **Periodic Checks**: Executes `bhosts -w | grep unavail` at configured intervals
2. **State Tracking**: Maintains a record of previously unavailable hosts
3. **Change Detection**: Compares current state with previous state
4. **Notification**: Sends alerts only when hosts transition between states

**State Transitions**:
- **Became Unavailable**: Host was ok, now unavailable → Send alert
- **Became Available**: Host was unavailable, now ok → Send recovery notification
- **No Change**: Host status unchanged → No notification

### API Control

#### Get Monitoring Status
```bash
GET /api/host-monitoring
```

Response:
```json
{
  "running": true,
  "interval": 300000,
  "lastCheck": "2026-01-15T14:30:00.000Z"
}
```

#### Start Monitoring
```bash
POST /api/host-monitoring/start
Content-Type: application/json

{
  "interval": 10  // Minutes
}
```

#### Stop Monitoring
```bash
POST /api/host-monitoring/stop
```

### Notification Format

```json
{
  "type": "STATUS_CHANGE",
  "changeType": "unavailable",  // or "available"
  "hosts": ["node800", "node801"],
  "timestamp": "2026-01-15T14:30:00.000Z"
}
```

---

## Hardware State Collection

### Purpose

Poll HPE OneView, Dell OpenManage Enterprise and Lenovo XClarity Administrator
for per-host hardware health, and surface it in the HW State tab.

### Implementation

- Scheduler: `src/server/utils/hwStateScheduler.js` (15 min, `HW_STATE_SCHEDULE_INTERVAL_MS`)
- Runner: `src/server/utils/hwStateRefresh.js` (`execFile` + single-flight guard, so a scheduled tick and a user-triggered refresh share one run)
- Collector: `scripts/hw_state_report.py` -> `data/hw-state/hw_state_*.json`
- Reader: `src/server/utils/hwStateStore.js` (newest snapshot, per-directory TTL cache, live LSF enrichment)

### Behaviour

- Read-only: the collector only issues `GET` requests to the vendor appliances.
- Per-vendor failures are recorded in the snapshot and shown as a "Partial data" banner; other vendors still collect.
- If all three vendors fail, no snapshot is written and the previous one continues to be served.
- This loop does **not** send notifications. Health-transition alerting is intentionally out of scope.

Full reference: `docs/HW-STATE.md`.

## Host Maintenance Monitoring

### Purpose

Monitor specific hosts during maintenance operations, tracking running jobs until completion, with optional automated reboot via Ansible Tower integration.

### Implementation

**Location**: `src/server/utils/hostMonitoringManager.js`

**Key Features**:
- Monitors **running jobs only** (RUN column from `bhosts -w`)
- 60-second check interval
- 2-week timeout (configurable via `MONITORING_TIMEOUT_MS`, default 14 days)
- State persistence across server restarts
- Optional Tower-based automated reboots
- Force restart capability for stuck sessions
- Tower workflow reconciliation when callbacks are delayed or missed

### Critical Fix (October 2025)

**Issue**: Previous version monitored NJOBS (total jobs) which includes suspended jobs (SSUSP, USUSP).  
**Fix**: Now correctly monitors RUN column (index 5 from `bhosts -w` output).  
**Impact**: Hosts with suspended jobs now complete monitoring correctly.

**bhosts Column Reference**:
```
Index: 0        1       2    3    4      5    6      7      8
Name:  HOST    STATUS  JL/U MAX  NJOBS  RUN  SSUSP  USUSP  RSV
       node373   closed  -    52   0      0    0      0      0
                                  ↑      ↑
                              Total  Running (USE THIS!)
```

### Monitoring Workflow

```mermaid
graph TD
    A[User Initiates Monitoring] --> B[Close Host]
    B --> C[Validate Host Status]
    C --> D[Start Monitoring Session]
    D --> E[60-Second Interval Check]
    E --> F{Running Jobs = 0?}
    F -->|No| G{Timeout Reached?}
    G -->|No| E
    G -->|Yes| H[Handle Timeout]
    F -->|Yes| I{Reboot Enabled?}
    I -->|Yes| J[Trigger Tower Automation]
    J --> K[Wait for Tower Callback]
    K --> L[LSF Initialization Delay]
    L --> M[Auto-Reopen Host]
    M --> N[Send Completion Notification]
    I -->|No| O[Send Completion Notification]
    O --> P[Keep Host Closed]
    H --> Q{Host Has 0 Jobs?}
    Q -->|Yes| I
    Q -->|No| R[Mark as Timeout]
    R --> N
```

### Monitoring Constants

```javascript
MONITORING_TIMEOUT = 14 * 24 * 60 * 60 * 1000;  // 2 weeks
MONITORING_CHECK_INTERVAL = 60000;              // 60 seconds
MAX_MONITORING_SESSIONS = 100;                  // Concurrent sessions
```

### Tower Reboot Recovery

When reboot automation is enabled, LSF-WebManage now treats the Tower workflow itself as the durable source of truth for reboot progress:

- The monitoring session persists the Tower workflow job ID and last known Tower state.
- The master monitoring loop polls Tower for `pending`, `waiting`, `running`, `successful`, `failed`, and `canceled` states.
- A delayed or missing callback no longer forces an immediate false timeout.
- After a server restart, `rebooting` sessions are restored and reconciled against Tower on the next monitoring cycle.
- When Tower reports success, LSF-WebManage schedules the normal LSF initialization delay and then reopens the host automatically.

### Initiating Monitoring

#### Via Web UI
1. Navigate to "Monitor Host" section
2. Enter hostname(s) (space-separated for multiple)
3. Enter reason for maintenance
4. Check "Enable automated reboot" if desired
5. Click "Start Monitoring"

#### Via TUI
```bash
# Without reboot
./bin/manage-cli.js monitor-host node373 --user admin --reason "Testing"

# With automated reboot
./bin/manage-cli.js monitor-host node373 node372 --user admin --reason "Linger user" --reboot

# Multiple hosts
./bin/manage-cli.js monitor-host node100 node101 node102 --user admin --reason "Maintenance" --reboot
```

#### Via API (Structured Format)
```bash
POST /api/execute
Content-Type: application/json

{
  "actionType": "MONITOR_HOST_STRUCTURED",
  "payload": {
    "hosts": ["node373"],
    "username": "admin",
    "reason": "GPU driver update",
    "reboot": true,
    "openAfterReboot": false
  }
}
```

#### Via API (Legacy String Format, still supported)
```bash
POST /api/execute
Content-Type: application/json

{
  "command": "monitor_host node373 \"admin\" \"GPU driver update\" --reboot"
}
```

#### Via Zabbix Integration
```bash
POST /api/zabbix/monitor
X-API-Key: your-api-key
Content-Type: application/json

{
  "host": "node132",
  "reason": "Zabbix alert: High temperature",
  "reboot": true,
  "user": "zabbix"
}
```

### Monitoring Process

#### 1. Host Closure
```bash
badmin hclose -C "<reason> (Monitoring requested by: <user>)" <hostname>
```

**Status Check**: Verifies host is in `closed_Adm` state before proceeding.

#### 2. Session Creation
```javascript
  {
    id: "monitor_1698765432_abc123",
    host: "node373",
    user: "admin",
    reason: "GPU driver update",
    shouldReboot: true,
    shouldOpen: true,
    startTime: "2026-01-15T14:00:00.000Z",
    lastCheckTime: "2026-01-15T14:00:00.000Z",
    status: "active",
  jobCount: 3,
  errorCount: 0
}
```

#### 3. Periodic Job Checks
Every 60 seconds:
```bash
bhosts -w <hostname>
```

**Parse Output**:
```javascript
const lines = output.trim().split('\n');
const columns = lines[1].trim().split(/\s+/);
const runningJobs = parseInt(columns[5], 10);  // RUN column
```

**Update Session**:
- Record current job count
- Update last check time
- Increment error count if bhosts fails

#### 4. Completion Detection
When `runningJobs === 0`:

**Without Reboot** (`shouldReboot: false`):
1. Send completion notification
2. Log completion event
3. Move session to history
4. **Keep host closed** for manual maintenance
5. Administrator manually reopens when ready

**With Reboot** (`shouldReboot: true`):
1. Trigger Tower automation workflow
2. Wait for Tower callback (15-minute timeout)
3. On callback success:
   - If `shouldOpen: true`:
     - Wait for configured LSF initialization delay (default: 6 minutes)
     - Execute `badmin hopen <hostname>`
   - If `shouldOpen: false`:
     - Keep host closed
   - Send completion notification
4. Clean up monitoring session

#### 5. Timeout Handling
After 2 weeks:
1. Check if host currently has 0 running jobs
2. If yes → Proceed with normal completion
3. If no → Mark as timeout, notify administrators

### Tower Automation Integration

**Purpose**: Automated host reboots via Ansible Tower workflow execution.

#### Configuration
```javascript
// In server.config.js
tower: {
  enabled: true,
  baseUrl: 'https://tower.example.com',
  workflowTemplateId: 14,
  token: process.env.TOWER_TOKEN,
  callbackUrl: 'http://localhost:3001/api/health/tower/callback',
  timeout: 30000,                    // API request timeout: 30 seconds
  lsfInitializationDelay: 360000,    // LSF wait after reboot: 6 minutes
  callbackTimeout: 3600000           // Callback timeout: 60 minutes (override with TOWER_CALLBACK_TIMEOUT_MS)
}
```

#### Tower Workflow
1. **Trigger Request**:
```javascript
POST https://tower.example.com/api/controller/v2/workflow_job_templates/<id>/launch/
Authorization: Bearer <tower_token>
Content-Type: application/json

{
  "extra_vars": {
    "target_host": "node373.example.com",
    "callback_url": "http://localhost:3001/api/health/tower/callback"
  }
}
```

2. **Tower Execution**:
   - Ansible playbook executes host reboot
   - Waits for host to come back online
   - Verifies services are running

3. **Callback**:
```javascript
POST /api/health/tower/callback
Content-Type: application/json

{
  "host": "node373.example.com",
  "changed": true,
  "elapsed": 184,
  "rebooted": true,
  "failed": false,
  "tower_JOBID": 12345
}
```

4. **Post-Callback**:
   - Configured LSF daemon initialization delay (default: 6 minutes)
   - Execute `badmin hopen node373`
   - Send completion notification

#### Error Handling
- **Tower API Failure**: Log error, send notification, keep host closed
- **Callback Timeout (15 min)**: Send timeout notification, keep host closed
- **Host Reopen Failure**: Log error, send notification for manual intervention

### State Persistence

#### Monitoring State File
**Location**: `data/monitoring-state.json`

**Purpose**: Allows monitoring sessions to survive server restarts.

**Content**:
```json
{
  "node373": {
    "id": "monitor_1698765432_abc123",
    "host": "node373",
    "user": "admin",
    "reason": "GPU driver update",
    "shouldReboot": true,
    "startTime": "2026-01-15T14:00:00.000Z",
    "lastCheckTime": "2026-01-15T14:01:00.000Z",
    "status": "active",
    "jobCount": 2,
    "errorCount": 0
  }
}
```

**On Server Start**: Active sessions are restored and monitoring resumes.

#### Monitoring History File
**Location**: `data/monitoring-history.json`

**Purpose**: Stores completed monitoring sessions for audit and analysis.

**Content**:
```json
[
  {
    "id": "monitor_1698765432_abc123",
    "host": "node373",
    "user": "admin",
    "reason": "GPU driver update",
    "shouldReboot": true,
    "startTime": "2026-01-15T14:00:00.000Z",
    "completionTime": "2026-01-15T16:30:00.000Z",
    "status": "completed",
    "totalDuration": 9000000,  // milliseconds
    "finalJobCount": 0
  }
]
```

**Retention**: Last 1000 completed sessions.

### Force Restart Capability

**Purpose**: Recover from stuck or timed-out monitoring sessions.

**Usage**:
```javascript
hostMonitoringManager.startMonitoring(
  'node373',
  'admin',
  'Retry after timeout',
  true,        // shouldReboot
  true         // forceRestart
);
```

**Behavior**:
- Stops existing monitoring interval
- Marks old session as cancelled
- Moves old session to history
- Starts fresh monitoring session

### Cancel a Monitoring Session

Cancelling stops the session without reopening the host. The session is retained in history with a `cancelled` status. If a Tower reboot job has already started, it continues independently.

```bash
POST /api/stop-host-monitoring
Content-Type: application/json

{ "hostname": "node373" }
```

### Notification Points

#### Monitor Start
```json
{
  "type": "INFO",
  "priority": "LOW",
  "message": "Started monitoring session for host node373",
  "details": "User: admin, Reason: GPU update, Reboot: true"
}
```

#### Job Count Updates (Debug)
Logged but not notified to reduce noise.

#### Monitor Complete (No Reboot)
```json
{
  "type": "SUCCESS",
  "priority": "MEDIUM",
  "action": "monitor_complete",
  "host": "node373",
  "user": "admin",
  "message": "Host node373 is now empty and ready for maintenance",
  "forceEmail": true
}
```

#### Monitor Complete (With Reboot)
```json
{
  "type": "SUCCESS",
  "priority": "MEDIUM",
  "action": "monitor_complete",
  "host": "node373",
  "user": "admin",
  "message": "Host node373 monitoring complete. Automated reboot triggered.",
  "details": "Tower workflow initiated. Host will reopen automatically after reboot."
}
```

#### Timeout
```json
{
  "type": "WARNING",
  "priority": "HIGH",
  "message": "Monitoring timeout for host node373 after 2 weeks",
  "details": "Current job count: 5. Manual intervention may be required."
}
```

#### Tower Callback Success
```json
{
  "type": "SUCCESS",
  "priority": "HIGH",
  "message": "Tower reboot completed for node373. Host reopening after LSF initialization delay (default: 6 minutes)."
}
```

#### Tower Callback Timeout
```json
{
  "type": "ERROR",
  "priority": "CRITICAL",
  "message": "Tower callback timeout for node373 after 15 minutes",
  "details": "Host remains closed. Manual verification required."
}
```

### Error Handling

#### Session Errors
- **Max Sessions Reached**: Reject new monitoring with error message
- **Host Not Found**: Validate before starting monitoring
- **Already Monitoring**: Reject unless `forceRestart=true`

#### Check Errors
- **bhosts Command Failure**: Increment error count, retry
- **Max Errors Reached (5)**: Mark session as failed, send notification
- **Parse Errors**: Log error, continue monitoring with last known count

#### Tower Errors
- **API Request Failure**: Retry with exponential backoff (2 attempts)
- **Callback Timeout**: Send critical notification, keep host closed
- **Reopen Failure**: Send error notification for manual intervention

### Monitoring Status Endpoints

#### Check Session Status (Zabbix)
```bash
GET /api/zabbix/status/node373
X-API-Key: your-api-key
```

Response:
```json
{
  "success": true,
  "host": "node373",
  "monitoring": {
    "active": true,
    "sessionId": "monitor_1698765432_abc123",
    "startTime": "2026-01-15T14:00:00.000Z",
    "lastCheckTime": "2026-01-15T14:01:00.000Z",
    "jobCount": 2,
    "status": "active",
    "shouldReboot": true,
    "shouldReopen": true,
    "user": "admin",
    "reason": "GPU update"
  }
}
```

### Best Practices

#### For System Administrators
1. **Use Reboot Flag** for routine maintenance (driver updates, kernel patches)
2. **Don't Use Reboot Flag** when manual intervention required
3. **Monitor Notifications** for completion alerts
4. **Check History** to analyze monitoring patterns and timing
5. **Use Force Restart** only when necessary to avoid duplicates

#### For Maintenance Planning
1. **Schedule During Off-Peak**: Jobs complete faster
2. **Communicate Intent**: Use descriptive reasons in monitoring
3. **Verify Completion**: Check host status before/after
4. **Track Patterns**: Use history to estimate completion times

#### For Automation
1. **Use Zabbix Integration** for automated triggers
2. **Set Reboot Flag** for automated workflows
3. **Monitor API Responses** for session IDs
4. **Track Status** via Zabbix status endpoints
5. **Handle Timeouts** gracefully in automation logic

### Troubleshooting

#### Host Not Completing Monitoring
1. Check current job count: `bhosts -w <hostname>`
2. Verify RUN column (not NJOBS)
3. Check for suspended jobs: `bjobs -u all -m <hostname>`
4. Review monitoring history for patterns
5. Consider force restart if stuck

#### Tower Reboot Failures
1. Verify Tower credentials and workflow ID
2. Check Tower workflow logs in Ansible Tower UI
3. Verify callback URL is reachable from Tower
4. Check network connectivity between systems
5. Review notification history for error details

#### Monitoring State Persistence Issues
1. Verify `data/` directory exists and is writable
2. Check file permissions on state files
3. Review server logs for file I/O errors
4. Manually inspect state JSON files
5. Restart server to trigger state restoration

### Logging

All monitoring events are logged to `/var/log/lsf-webmanage/manage.log`:

```
2026-01-15 14:00:00 - INFO - Started monitoring session monitor_123 for host node373
2026-01-15 14:01:00 - DEBUG - Host node373 check: 2 running jobs
2026-01-15 14:02:00 - DEBUG - Host node373 check: 1 running jobs
2026-01-15 14:03:00 - INFO - Host node373 now empty (0 jobs), triggering reboot
2026-01-15 14:03:05 - INFO - Tower reboot request successful for node373
2026-01-15 14:18:00 - INFO - Tower callback received for node373
2026-01-15 14:24:00 - INFO - Host node373 reopened after LSF initialization
2026-01-15 14:24:01 - SUCCESS - Monitoring complete for node373
```

---

## Comparison: Availability vs Maintenance

| Feature | Availability Monitoring | Maintenance Monitoring |
|---------|------------------------|------------------------|
| **Scope** | Cluster-wide | Per-host |
| **Purpose** | Detect health issues | Support maintenance work |
| **Trigger** | Automatic (background) | Manual (on-demand) |
| **Interval** | 5 minutes (configurable) | 60 seconds (fixed) |
| **Actions** | Notify only | Close → Monitor → Reboot → Reopen |
| **Persistence** | None (stateless) | Full (survives restarts) |
| **Timeout** | None | 2 weeks |
| **Integration** | Basic notifications | Tower automation |
| **API Control** | Start/Stop monitoring | Individual session management |

---

## Future Enhancements

### Planned Features
- Web UI dashboard for active monitoring sessions
- Historical analytics and trends
- Predictive maintenance based on job patterns
- Integration with additional automation platforms
- Monitoring session pause/resume capability
- Email digest for weekly monitoring summary

### Under Consideration
- Multi-host batch monitoring with dependencies
- Monitoring session scheduling (future start time)
- Custom notification rules per session
- Integration with ticketing systems
- Monitoring SLA tracking and reporting

---

**Last Updated**: February 2026  
**Critical Fix**: October 16, 2025 - RUN column monitoring  
**Next Review**: After major monitoring changes
