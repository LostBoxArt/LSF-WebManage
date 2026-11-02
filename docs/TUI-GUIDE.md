# Terminal User Interface (TUI) Guide

## Overview

The LSF-WebManage Terminal User Interface (TUI) provides full-featured command-line access to all system management capabilities. Built on the same unified backend as the Web GUI, the TUI ensures consistent behavior and feature parity across interfaces.

**Location**: `/opt/lsf-webmanage/TUI/`  
**Entry Point**: `bin/manage-cli.js`  
**Unified Architecture**: Shares `/api/execute` endpoint with Web GUI

---

## Key Features

- **Full Feature Parity**: All Web GUI features available via CLI
- **Unified Backend**: Same API endpoints and command processing
- **Dual Modes**: Interactive menu-driven and direct command-line execution
- **Batch Support**: Script-friendly for automation
- **Consistent Behavior**: Identical error handling and logging as Web GUI

---

## Installation

### Prerequisites
- Node.js 20+ (LTS)
- Access to LSF-WebManage server
- Network connectivity to API endpoint

### Install Dependencies

```bash
cd TUI
npm install
```

### Configuration

**File**: `~/.lsf-webmanage.json` (or a path passed with `-c/--config`, or
`/etc/lsf-webmanage/config.json` when installed system-wide). Defaults come from
`TUI/src/config.js`.

```json
{
  "apiEndpoint": "http://localhost:3001/api/execute",
  "certificatePath": "",
  "rejectUnauthorized": false,
  "logFile": "/opt/lsf-webmanage/logs/manage.log",
  "debug": false
}
```

**Authentication**: the CLI sends `x-client-type: tui` plus the shared secret
from `TUI_CLIENT_TOKEN`. Set the same value in the server environment
(`TUI_CLIENT_TOKEN`) and in the CLI environment (or `clientToken` in the config
file). Without it the API answers `401 Authentication required`.

**Configuration Options**:
- `apiEndpoint`: LSF-WebManage API URL
- `certificatePath`: SSL certificate path (optional)
- `rejectUnauthorized`: SSL verification (false for self-signed certs)
- `logFile`: TUI operation log file
- `debug`: Enable verbose logging

---

## Usage Modes

### Interactive Mode

**Launch**:
```bash
cd TUI
./bin/manage-cli.js
```

**Features**:
- Menu-driven navigation
- Guided input prompts
- Built-in help text
- Visual feedback

**Example Session**:
```
LSF-WebManage TUI v1.0
═══════════════════════════════════════

Main Menu:
  1. Check Host Status
  2. List Closed Hosts
  3. Open Hosts
  4. Close Hosts
  5. Monitor Host
  6. Check Unavailable Hosts
  7. Manage GPFS
  8. Reports
  0. Exit

Select option: 2

✓ Executing: check_closed_hosts --sort jobs

Host: node132, Status: closed_Adm, Running Jobs: 0, Reason: Maintenance
Host: node373, Status: closed_Adm, Running Jobs: 2, Reason: GPU testing
Total closed hosts found: 2
```

### Command-Line Mode

**Direct Execution**:
```bash
cd TUI
./bin/manage-cli.js <command> [options]
```

**Examples**:
```bash
# Open hosts
./bin/manage-cli.js open-hosts node800 --user admin

# Close hosts with reason
./bin/manage-cli.js close-hosts node800 --user admin --reason "Maintenance"

# Monitor with automated reboot
./bin/manage-cli.js monitor-host node373 --user admin --reason "Testing" --reboot

# Check closed hosts
./bin/manage-cli.js list-closed --sort jobs

# Check unavailable hosts
./bin/manage-cli.js check-availability
```

---

## Available Commands

### Host Management

#### open-hosts
**Purpose**: Open one or more hosts for job scheduling

**Syntax**:
```bash
./bin/manage-cli.js open-hosts <host1> [host2...] --user <username>
```

**Examples**:
```bash
./bin/manage-cli.js open-hosts node800 --user admin
./bin/manage-cli.js open-hosts node800 node801 node802 --user admin
```

**Backend**: Converts to `OPEN_HOSTS_STRUCTURED` action

#### close-hosts
**Purpose**: Close one or more hosts for maintenance

**Syntax**:
```bash
./bin/manage-cli.js close-hosts <host1> [host2...] --user <username> --reason <reason>
```

**Examples**:
```bash
./bin/manage-cli.js close-hosts node800 --user admin --reason "GPU driver update"
./bin/manage-cli.js close-hosts node100 node101 --user admin --reason "Batch maintenance"
```

**Backend**: Converts to `CLOSE_HOSTS_STRUCTURED` action

#### monitor-host
**Purpose**: Monitor host until jobs complete with optional automated reboot

**Syntax**:
```bash
./bin/manage-cli.js monitor-host <host1> [host2...] --user <username> --reason <reason> [--reboot]
```

**Examples**:
```bash
# Basic monitoring (no reboot)
./bin/manage-cli.js monitor-host node373 --user admin --reason "Testing"

# With automated reboot
./bin/manage-cli.js monitor-host node373 --user admin --reason "Linger user" --reboot

# Multiple hosts
./bin/manage-cli.js monitor-host node100 node101 node102 --user admin --reason "Maintenance" --reboot
```

**Backend**: Converts to `MONITOR_HOST_STRUCTURED`

### Status Checking

#### list-closed
**Purpose**: List all administratively closed hosts

**Syntax**:
```bash
./bin/manage-cli.js list-closed [--sort {name|jobs}]
```

**Examples**:
```bash
./bin/manage-cli.js list-closed
./bin/manage-cli.js list-closed --sort jobs
```

**Backend**: `check_closed_hosts --sort <field>`

#### check-availability
**Purpose**: List all unavailable hosts

**Syntax**:
```bash
./bin/manage-cli.js check-availability
```

**Backend**: `check_unavailable_hosts`

#### check-host
**Purpose**: Get detailed status of a specific host

**Syntax**:
```bash
./bin/manage-cli.js check-host <hostname>
```

**Example**:
```bash
./bin/manage-cli.js check-host node800
```

**Backend**: `check_host_status <hostname>`

### GPFS Management

#### gpfs show_health
**Purpose**: Check GPFS health on nodes

**Syntax**:
```bash
./bin/manage-cli.js gpfs show_health <nodes>
```

**Example**:
```bash
./bin/manage-cli.js gpfs show_health node800,node801,node802
```

**Backend**: `manage_gpfs show_health <nodes>`

#### gpfs resolve_event
**Purpose**: Resolve GPFS health event

**Syntax**:
```bash
./bin/manage-cli.js gpfs resolve_event <eventId> <nodes>
```

**Example**:
```bash
./bin/manage-cli.js gpfs resolve_event 12345 node800
```

**Backend**: `manage_gpfs resolve_event <eventId> <nodes>`

#### gpfs start_gpfs
**Purpose**: Start GPFS on nodes

**Syntax**:
```bash
./bin/manage-cli.js gpfs start_gpfs <nodes>
```

**Example**:
```bash
./bin/manage-cli.js gpfs start_gpfs node800,node801,node802
```

**Backend**: `manage_gpfs start_gpfs <nodes>`

### Reports

#### reports weekly
**Purpose**: Get weekly usage report

**Syntax**:
```bash
./bin/manage-cli.js reports weekly [period]
```

**Examples**:
```bash
./bin/manage-cli.js reports weekly          # Current week
./bin/manage-cli.js reports weekly 2025-W03  # Specific week
```

#### reports monthly
**Purpose**: Get monthly usage report

**Syntax**:
```bash
./bin/manage-cli.js reports monthly [period]
```

**Examples**:
```bash
./bin/manage-cli.js reports monthly         # Current month
./bin/manage-cli.js reports monthly 2025-01  # Specific month
```

---

## Command Conversion Architecture

### Unified Processing

Both TUI and Web GUI use the same `/api/execute` endpoint:

```
TUI Command String
    ↓
Executor (src/executor.js)
    ↓
Format Conversion (if needed)
    ↓
POST /api/execute
    ↓
Command Service
    ↓
LSF / Bash Scripts
```

### Automatic Conversion

The TUI executor automatically converts primary host state-changing commands to structured payloads:

**TUI Input**:
```bash
./bin/manage-cli.js open-hosts node800 --user admin
```

**Converted Payload**:
```javascript
{
  actionType: 'OPEN_HOSTS_STRUCTURED',
  payload: {
    hosts: ['node800'],
    username: 'admin'
  }
}
```

**TUI Input**:
```bash
./bin/manage-cli.js close-hosts node800 --user admin --reason "Maintenance"
```

**Converted Payload**:
```javascript
{
  actionType: 'CLOSE_HOSTS_STRUCTURED',
  payload: {
    hosts: ['node800'],
    username: 'admin',
    reason: 'Maintenance'
  }
}
```

**TUI Input**:
```bash
./bin/manage-cli.js monitor-host node800 --user admin --reason "Testing" --reboot
```

**Converted Payload**:
```javascript
{
  actionType: 'MONITOR_HOST_STRUCTURED',
  payload: {
    hosts: ['node800'],
    username: 'admin',
    reason: 'Testing',
    reboot: true
  }
}
```

### Compatibility String Commands

Read-oriented and compatibility commands remain as formatted strings:

**TUI Input**:
```bash
./bin/manage-cli.js list-closed --sort jobs
```

**Sent Payload**:
```javascript
{
  command: 'check_closed_hosts --sort jobs'
}
```

---

## Client Identification

TUI requests include a special header for server-side identification:

```javascript
headers: {
  'Content-Type': 'application/json',
  'x-client-type': 'tui',
  'User-Agent': 'LSF-WebManage-TUI/1.0'
}
```

**Server-Side Usage**:
```javascript
const isTUI = req.headers['x-client-type'] === 'tui';
if (isTUI && commandOrPayload.payload.username) {
  // Use username from payload for TUI attribution
  userName = commandOrPayload.payload.username;
}
```

---

## User Attribution

### Structured Commands

User attribution embedded in payload:

```javascript
{
  actionType: 'OPEN_HOSTS_STRUCTURED',
  payload: {
    hosts: ['node800'],
    username: 'admin'   // Used for logging and notifications
  }
}
```

### Compatibility String Commands

User attribution is embedded only in the remaining string-based compatibility paths:

```javascript
{
  command: 'check_closed_hosts --sort jobs'
}
```

---

## Output Formatting

### Standard Output

```bash
$ ./bin/manage-cli.js list-closed --sort jobs

✓ Executing: check_closed_hosts --sort jobs

Host: node132, Status: closed_Adm, Running Jobs: 0, Reason: Linger cleanup
Host: node373, Status: closed_Adm, Running Jobs: 2, Reason: GPU testing
Host: node800, Status: closed_Adm, Running Jobs: 5, Reason: Maintenance
Total closed hosts found: 3
```

### Error Output

```bash
$ ./bin/manage-cli.js open-hosts node999 --user admin

✗ Command failed

ERROR: Host node999 not found
```

### Loading Indicators

```bash
$ ./bin/manage-cli.js monitor-host node800 --user admin --reason "Testing"

⠹ Executing command...
```

---

## Scripting & Automation

### Batch Operations

```bash
#!/bin/bash

# Close multiple hosts for maintenance
hosts="node100 node101 node102 node103"
for host in $hosts; do
  ./bin/manage-cli.js close-hosts $host --user script --reason "Automated maintenance"
done
```

### Exit Codes

- `0` - Success
- `1` - Command execution error
- `2` - Invalid arguments
- `3` - Connection error

**Example**:
```bash
#!/bin/bash

./bin/manage-cli.js open-hosts node800 --user script
if [ $? -eq 0 ]; then
  echo "Host opened successfully"
else
  echo "Failed to open host"
  exit 1
fi
```

### Parsing Output

```bash
#!/bin/bash

# Get closed hosts count
output=$(./bin/manage-cli.js list-closed)
count=$(echo "$output" | grep "Total closed hosts found" | awk '{print $5}')
echo "Closed hosts: $count"
```

---

## Authentication

### Session-Based

TUI uses the same session-based authentication as Web GUI:

1. Login credentials stored in session
2. Session cookie managed automatically
3. Auto-logout on session expiration

### Cookie Storage

**Location**: `.cli-cookies.json` (in TUI directory)

**Format**:
```json
{
  "connect.sid": "s%3A..."
}
```

**Security**: File permissions restricted to user only

---

## Error Handling

### Connection Errors

```
✗ Server unreachable

Cannot connect to server at http://localhost:3001/api
Please check:
- Network connectivity
- Server status
- Certificate configuration
- API endpoint in your config file
```

### Authentication Errors

```
✗ Authentication failed

Invalid credentials or session expired
Please log in again
```

### Command Errors

```
✗ Command failed

ERROR: Host node800 not found
```

---

## Debugging

### Enable Debug Mode

**Config File**:
```json
{
  "debug": true
}
```

**Output**:
```
[DEBUG] SSL verification: Enabled
[DEBUG] Executing: check_closed_hosts --sort jobs
[DEBUG] API Response: 200 OK
[DEBUG] Response time: 245ms
```

### Log File

**Location**: `TUI/bin/manage-cli.log`

**Content**:
```
2026-01-15T14:30:00.000Z - Executing: check_closed_hosts --sort jobs
2026-01-15T14:30:00.245Z - Success: 3 hosts found
2026-01-15T14:31:00.000Z - Executing: open_hosts node800 admin
2026-01-15T14:31:00.512Z - Success: Host opened
```

---

## Best Practices

### For Daily Use

1. **Use Full Names**: Provide descriptive usernames for better audit trails
2. **Include Reasons**: Always provide clear reasons for close/monitor operations
3. **Check Before Close**: Verify host status before closing
4. **Monitor Completions**: Check notifications for monitoring completion alerts

### For Scripting

1. **Check Exit Codes**: Always verify command success in scripts
2. **Parse Carefully**: Output format may change, use robust parsing
3. **Handle Errors**: Implement proper error handling and logging
4. **Test Thoroughly**: Test scripts in non-production first

### For Automation

1. **Use Structured Format**: Structured commands are more reliable
2. **Implement Retries**: Add retry logic for transient failures
3. **Log Everything**: Comprehensive logging for troubleshooting
4. **Monitor Results**: Track automation success rates

---

## Troubleshooting

### Command Not Found

**Error**: `./bin/manage-cli.js: command not found`

**Solution**:
```bash
chmod +x ./bin/manage-cli.js
```

### Connection Issues

**Error**: `Cannot connect to server`

**Solutions**:
1. Verify API endpoint in config
2. Check network connectivity: `ping localhost`
3. Test API manually: `curl http://localhost:3001/api/health`
4. Check firewall rules

### SSL Certificate Errors

**Error**: `certificate verify failed`

**Solutions**:
1. Set `rejectUnauthorized: false` in config (for self-signed certs)
2. Provide valid certificate path in `certificatePath`
3. Update CA certificates on system

### Permission Denied

**Error**: `Permission denied executing command`

**Solutions**:
1. Verify user is in `admins` group
2. Check LSF permissions
3. Verify server-side authentication

---

## Future Enhancements

### Planned Features
- Interactive login prompt
- Command history with up/down arrows
- Tab completion for hostnames
- Colorized output themes
- Progress bars for long operations

### Under Consideration
- Output format options (JSON, CSV, table)
- Command aliases and shortcuts
- Saved command presets
- Multi-server support
- SSH tunnel integration

---

## Comparison: TUI vs Web GUI

| Feature | TUI | Web GUI |
|---------|-----|---------|
| **Access** | Terminal/SSH | Browser |
| **Authentication** | Session-based | Session-based |
| **Commands** | All supported | All supported |
| **Backend** | Shared | Shared |
| **Real-time Updates** | Poll-based | SSE streaming |
| **Automation** | Excellent | Limited |
| **Visuals** | Text-based | Rich UI |
| **Learning Curve** | Steeper | Gentler |

---

**Last Updated**: February 2026  
**TUI Location**: `/opt/lsf-webmanage/TUI/`  
**Shared Backend**: `/api/execute` endpoint
