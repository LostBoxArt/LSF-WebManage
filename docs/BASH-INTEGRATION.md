# Bash Script Integration

## Overview

LSF-WebManage integrates with several bash scripts to perform system operations and host management tasks. These scripts provide the foundation for host status checking, monitoring initiation, and GPFS management.

**Location**: `/opt/lsf-webmanage/bash/`

---

## Script Inventory

### check.sh
**Purpose**: Host status operations

**Functions**:
- `check_host_status <hostname>` - Get status of a specific host
- `check_closed_hosts [--sort {name|jobs}]` - List all closed hosts with details

**Usage**:
```bash
./check.sh --status node800
./check.sh --closed --sort jobs
```

### monitor_host.sh (standalone helper)
**Purpose**: Initiate host monitoring

**Function**: Close host(s) and validate initial state before background monitoring

**Usage**:
```bash
./monitor_host.sh <hostname> <username> <reason> [--no-log]
```

### gphealth.sh
**Purpose**: GPFS health operations

**Functions**: Wrapper for GPFS-related mmhealth commands

**Usage**:
```bash
./gphealth.sh <action> <nodes>
```

### log_utils.sh
**Purpose**: Shared logging utilities

**Functions**: Logging helpers sourced by other scripts

---

## Core Scripts

### check.sh

Full-featured host status checking and reporting script.

#### check_host_status Function

**Purpose**: Check status of a specific host

**Implementation**:
```bash
check_host_status() {
    local host="$1"
    output=$(bhosts -l "$host" 2>/dev/null)
    host_name=$(echo "$output" | grep -m 1 "HOST" | awk '{print $2}')
    status=$(echo "$output" | grep -A 1 "STATUS" | tail -n 1 | awk '{print $1}')
    admin_action_comment=$(echo "$output" | grep -m 1 "ADMIN ACTION COMMENT" | sed -E 's/.*COMMENT: "(.*)"/\1/')
    running_jobs=$(echo "$output" | grep -A 1 "STATUS" | tail -n 1 | awk '{print $6}')
    
    # Determine reason based on status
    if [[ "$status" == "ok" || "$status" == "open" ]]; then
        reason="OPEN"
    elif [[ "$status" == "closed_Full" ]]; then
        reason="FULL"
    else
        reason="${admin_action_comment:-N/A}"
    fi
    
    echo "Host: $host_name, Status: $status, Running Jobs: $running_jobs, Reason: $reason"
}
```

**Output Format**:
```
Host: node800, Status: closed_Adm, Running Jobs: 3, Reason: GPU driver update (Monitoring requested by: admin)
```

**Status Values**:
- `ok` / `open` - Host is operational and accepting jobs
- `closed_Adm` - Host closed by administrator  
- `closed_Full` - Host is full (at job capacity)
- `unavail` - Host is unavailable

#### check_closed_hosts Function

**Purpose**: List all administratively closed hosts

**Implementation**:
```bash
check_closed_hosts() {
    local sort_by="$1"
    closed_hosts=$(bhosts -w | grep closed_A | awk '{print $1}')
    
    # Process each host
    for host in $closed_hosts; do
        output=$(bhosts -l "$host" 2>/dev/null)
        # Extract details...
        results+=("$host_name|$running_jobs|Host: $host_name, Status: $status, Running Jobs: $running_jobs, Reason: $reason")
    done
    
    # Sort results
    if [[ "$sort_by" == "jobs" ]]; then
        printf '%s\n' "${results[@]}" | sort -t'|' -k2,2n | cut -d'|' -f3-
    else
        printf '%s\n' "${results[@]}" | sort -t'|' -k1,1 | cut -d'|' -f3-
    fi
}
```

**Sorting**:
- `--sort name` - Sort alphabetically by hostname (default)
- `--sort jobs` - Sort numerically by running job count (ascending)

**Output Example**:
```
Host: node132, Status: closed_Adm, Running Jobs: 0, Reason: Linger user cleanup
Host: node373, Status: closed_Adm, Running Jobs: 2, Reason: GPU testing
Host: node800, Status: closed_Adm, Running Jobs: 5, Reason: Scheduled maintenance
Total closed hosts found: 3
```

**Command Line Usage**:
```bash
# Check specific host
./check.sh --status node800

# List closed hosts (sorted by name)
./check.sh --closed

# List closed hosts (sorted by job count)
./check.sh --closed --sort jobs
```

### monitor_host.sh (standalone helper)

Initiates monitoring sessions for maintenance operations.

**Purpose**: Close host(s) and validate initial state before backend takes over monitoring

**Implementation**:
```bash
monitor_host() {
    local hosts="$1"
    local user_name="$2"
    local reason="$3"
    
    # Convert space-separated hosts into array
    IFS=' ' read -r -a host_array <<< "$hosts"
    
    # Process each host
    for host in "${host_array[@]}"; do
        # Validate host exists
        if ! bhosts "$host" >/dev/null 2>&1; then
            echo "Error: Host $host not found"
            continue
        fi
        
        # Check current status
        current_status=$(bhosts -w "$host" 2>/dev/null | awk 'NR==2 {print $2}')
        
        if [ "$current_status" != "closed_Adm" ]; then
            # Close the host
            if ! badmin hclose -C "$reason (Monitoring requested by: $user_name)" "$host"; then
                echo "Error: Failed to close host $host"
                continue
            fi
            echo "Host $host closed for monitoring by $user_name. Reason: $reason"
        else
            echo "Host $host is already closed, continuing with monitoring"
        fi
        
        # Check for running jobs
        job_count=$(check_host_jobs "$host")
        if [ "$job_count" == "-1" ]; then
            echo "Error: Could not retrieve job information for host $host"
            continue
        fi
    done
}
```

**Notes**:
- Script validates host existence before proceeding
- Closes host if not already closed
- Returns initial job count
- Background monitoring handled by `hostMonitoringManager.js`

**Command Line Usage**:
```bash
./monitor_host.sh node373 admin "GPU driver update"
./monitor_host.sh "node100 node101" admin "Batch maintenance" --no-log
```

### gphealth.sh

GPFS health and management operations.

**Purpose**: Wrapper for GPFS mmhealth and mmstartup commands

**Supported Actions**:
- `show_health` - Display node health
- `resolve_event` - Resolve health events
- `start_gpfs` - Start GPFS on nodes

**Command Mapping**:
```bash
manage_gpfs show_health <nodes>  → sudo mmhealth node show -N <nodes>
manage_gpfs resolve_event <eventId> <nodes>  → sudo mmhealth event resolve <eventId> -N <nodes>
manage_gpfs start_gpfs <nodes>  → sudo mmstartup -N <nodes>
```

**Example Usage**:
```bash
# Via API (actual execution)
manage_gpfs show_health node800,node801
manage_gpfs resolve_event 12345 node800
manage_gpfs start_gpfs node800,node801,node802
```

---

## Integration with Backend

### Shell Command Mapping

**Location**: `src/server/utils/shell.js`

The `executeShellCommand` function maps API commands to bash scripts:

```javascript
export const executeShellCommand = (command) => {
  let modifiedCommand = command;
  
  if (command.startsWith('check_host_status')) {
    modifiedCommand = `${BASH_DIR}/check.sh --status ${command.replace('check_host_status', '')}`;
  } 
  else if (command.startsWith('check_closed_hosts')) {
    modifiedCommand = `${BASH_DIR}/check.sh --closed ${command.replace('check_closed_hosts', '')}`;
  } 
  else if (command.startsWith('check_unavailable_hosts')) {
    modifiedCommand = `bhosts -w | grep unavail || echo "No unavailable hosts found"`;
  } 
  // monitor_host uses the structured MONITOR_HOST_STRUCTURED action 
  else if (command.startsWith('manage_gpfs')) {
    // Direct GPFS command mapping...
  }
  
  // Execute with proper error handling and buffering
  exec(modifiedCommand, { maxBuffer: 50 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) reject(new Error((stderr || stdout || '').trim() || error.message));
    else resolve(stdout);
  });
}
```

Note:
- The primary Web and TUI monitor-host flows no longer depend on this string path; they use the structured `MONITOR_HOST_STRUCTURED` API contract.
- `monitor_host ...` is not a legacy string command: the API only accepts `MONITOR_HOST_STRUCTURED`. `bash/monitor_host.sh` is a standalone administrator helper.

### GPFS Stream Handling

- GPFS commands can emit useful output on stderr even when they succeed.
- The `manage_gpfs` mappings in `shell.js` capture both streams (`2>&1`) so Web/TUI output is visible.
- On failures, stderr/stdout details are returned in the API error to avoid opaque "no output" behavior.

### Command Service Integration

**Location**: `src/server/services/command.service.js`

Commands flow through the command service:

```
Web UI / TUI
    ↓
POST /api/execute
    ↓
commandService.executeCommand()
    ↓
executeShellCommand()
    ↓
Bash Script
    ↓
LSF Commands (bhosts, badmin, bjobs, etc.)
```

---

## Host Status Types

### Open Status
- **Status**: `ok` or `open`
- **Indicates**: Host is accepting new jobs
- **Reason**: Shows as "OPEN"
- **Admin Comment**: Empty or null

### Closed Admin
- **Status**: `closed_Adm`
- **Indicates**: Administrator-closed for maintenance
- **Reason**: Admin action comment or specific reason
- **Example**: "GPU driver update (Monitoring requested by: admin)"

### Closed Full
- **Status**: `closed_Full`
- **Indicates**: Host reached job capacity
- **Reason**: "FULL"
- **Admin Comment**: Typically empty

### Unavailable
- **Status**: `unavail`
- **Indicates**: Host is down or unreachable
- **Reason**: "N/A"
- **Detection**: Automatic via background monitoring

---

## LSF Command Output Parsing

### bhosts -w Output

```
HOST_NAME   STATUS JL/U  MAX NJOBS  RUN SSUSP USUSP RSV
node373       closed  -     52    0     0    0     0    0
node800       ok      -     52   48    48    0     0    0
node801    unavail    -     52    -     -    -     -    -
```

**Columns**:
- `HOST_NAME` (0) - Hostname
- `STATUS` (1) - Current status  
- `MAX` (3) - Maximum job slots
- `NJOBS` (4) - Total jobs (including suspended)
- `RUN` (5) - **Running jobs only** (used for monitoring)
- `SSUSP` (6) - System-suspended jobs
- `USUSP` (7) - User-suspended jobs

### bhosts -l Output

Detailed host information used by `check_host_status`:

```
HOST: node800
STATUS          CPUF  JL/U    MAX  NJOBS    RUN  SSUSP  USUSP    RSV
ok             16.52     -     52     48     48      0      0      0

ADMIN ACTION COMMENT: "Scheduled maintenance (Monitoring requested by: admin)"
```

**Parsed Fields**:
- Host name from first line
- Status from STATUS section
- Running jobs from RUN column
- Admin comment from ADMIN ACTION COMMENT line

---

## Error Handling

### Script-Level Errors

**Invalid Hostname**:
```bash
Error: Host node999 not found
```

**Missing Arguments**:
```bash
Usage: ./check.sh --closed [--sort {name|jobs}] OR ./check.sh --status <hostname>
```

**Permission Issues**:
```bash
Error: Failed to close host node800
Permission denied
```

### System-Level Errors

**bhosts Command Failure**:
- Network issues connecting to LSF master
- LSF daemons not running
- Insufficient permissions

**Output Parsing Errors**:
- Unexpected bhosts output format
- Missing fields in response
- Empty or malformed data

### Backend Error Handling

```javascript
try {
  const output = await executeShellCommand(command);
  return { success: true, output };
} catch (error) {
  console.error(`Command failed: ${error.message}`);
  return { error: error.message };
}
```

---

## Modern Architecture Changes

### Deprecated: open_hosts.sh & close_hosts.sh

**⚠️ ARCHITECTURAL CHANGE**: These bash scripts have been **removed**.

**Old Approach** (deprecated):
```bash
./open_hosts.sh node800 admin
./close_hosts.sh node800 admin "Maintenance"
```

**New Approach** (current):
- Uses **structured API format** processed directly by command service
- Direct LSF commands: `badmin hopen` / `badmin hclose`
- No bash script intermediary

**Current Implementation**:
```javascript
// Structured format (Web GUI & TUI)
{
  actionType: 'OPEN_HOSTS_STRUCTURED',
  payload: {
    hosts: ['node800', 'node801'],
    username: 'admin'
  }
}

// Backend execution
badmin hopen 'node800'
badmin hopen 'node801'
```

**Benefits**:
- Consistent error handling
- Proper user attribution
- Better logging integration
- Reduced code duplication

---

## Output Processing

### Structured Output

Scripts output parseable text format:

```
Host: node800, Status: closed_Adm, Running Jobs: 3, Reason: Maintenance
```

**Parsing Pattern**:
```javascript
const line = "Host: node800, Status: closed_Adm, Running Jobs: 3, Reason: Maintenance";
const match = line.match(/^Host:\s*(?<hostname>[^,]+),\s*Status:\s*(?<status>[^,]+),\s*Running Jobs:\s*(?<runningJobs>\d+),\s*Reason:\s*(?<reason>.+)$/);
```

Current implementation note:
- Route handlers now use shared parser utilities instead of duplicating per-route string splitting.

### Frontend Integration

```typescript
// In CheckHost.tsx
const handleCheck = async (type: string) => {
  const command = type === 'closed' 
    ? 'check_closed_hosts --sort jobs'
    : 'check_unavailable_hosts';
    
  await onExecute(command);
};
```

---

## Best Practices

### Script Development

1. **Use Functions**: Modular design for reusability
2. **Validate Inputs**: Check all parameters before execution
3. **Handle Errors**: Graceful failure with meaningful messages
4. **Structured Output**: Consistent, parseable format
5. **Document Usage**: Clear help text and examples

### Integration

1. **Command Mapping**: Clear mapping in `shell.js`
2. **Error Propagation**: Preserve error details through stack
3. **Buffer Size**: Large buffer for extensive output (50MB)
4. **Timeout Handling**: Appropriate timeouts for long-running commands

### Security

1. **Input Sanitization**: Escape special characters
2. **Path Validation**: Verify script existence before execution
3. **Permission Checks**: Proper file and LSF permissions
4. **Audit Logging**: Log all script executions

---

## Troubleshooting

### Script Not Found

**Error**: `Script not found: /opt/lsf-webmanage/bash/check.sh`

**Solutions**:
- Verify bash/ directory exists in project root
- Check file permissions (executable)
- Confirm BASH_DIR path in shell.js

### bhosts Command Fails

**Error**: `bhosts: command not found`

**Solutions**:
- Add LSF bin to PATH: `export PATH=$PATH:/opt/lsf/bin`
- Source LSF environment: `source /opt/lsf/conf/profile.lsf`
- Check LSF installation

### Permission Denied

**Error**: `badmin: Permission denied`

**Solutions**:
- Verify user is in LSF admin group
- Check LSF permissions: `badmin showconf`
- Run server with appropriate user account

### Output Parsing Errors

**Error**: `Cannot read property 'replace' of undefined`

**Solutions**:
- Verify bhosts output format hasn't changed
- Check for empty responses
- Add null checks in parsing logic
- Log raw output for debugging

---

## Future Enhancements

### Planned Improvements
- Unified script error codes
- JSON output mode for easier parsing
- Progress indicators for long operations
- Script health checks and validation

### Under Consideration
- Async bash script execution
- Script output caching
- Real-time output streaming
- Script dependency management

---

**Last Updated**: October 2025  
**Script Location**: `/opt/lsf-webmanage/bash/`  
**Integration Point**: `src/server/utils/shell.js`
