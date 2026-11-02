# IBM Spectrum LSF Integration

## Overview

LSF-WebManage extensively integrates with IBM Spectrum LSF (Load Sharing Facility) to monitor and manage the HPC cluster. All host management, job monitoring, and resource allocation features are built on LSF commands executed via the backend.

**LSF Version**: IBM Spectrum LSF Standard 10.1.0.14 (June 2024)  
**Cluster**: example-cluster  
**Master**: lsf-master.example.com  
**Integration Layer**: `src/server/utils/lsfCommands.js`, `src/server/utils/shell.js` and bash scripts

---

## What is IBM Spectrum LSF?

IBM Spectrum LSF is an enterprise-class workload management and job scheduling platform for HPC and distributed computing environments.

**Key Capabilities**:
- Job scheduling and resource allocation
- Host and queue management
- Load balancing and fair-share policies
- Job monitoring and reporting
- Resource reservation and preemption

**History**:
- Originally developed as Platform LSF at University of Toronto (Utopia project)
- Acquired by IBM in 2012
- Rebranded as IBM Spectrum LSF

---

## LSF Commands Used by LSF-WebManage

### Host Management

#### bhosts
**Purpose**: Display host status and resource information

**Modern Usage (JavaScript)**:
```javascript
// Use the optimized lsfCommands utility (src/server/utils/lsfCommands.js)
import { getHostStatus, getAllHostsStatus, getGpuHosts } from './utils/lsfCommands.js';

const status = await getHostStatus('node072');  // Single host (JSON-based)
const closedHosts = await getAllHostsStatus({ statusFilter: 'closed_Adm' });  // Filtered query
const gpuHosts = await getGpuHosts();  // GPU hosts with allocation info
```

**Command-Line Usage**:
```bash
bhosts -w -noheader                                    # Wide format, no header
bhosts -l <hostname>                                   # Detailed format
bhosts -o "HOST_NAME STATUS RUN MAX" -json             # JSON output (LSF 10.1+)
bhosts -w -noheader -R "status==closed_Adm && run==0"  # Resource filtering
```

**Output Format (bhosts -w -noheader)**:
```
HOST_NAME   STATUS JL/U  MAX NJOBS  RUN SSUSP USUSP RSV
node373       closed  -     52    0     0    0     0    0
node800       ok      -     52   48    48    0     0    0
node801    unavail    -     52    -     -    -     -    -
```

**Column Definitions**:
- `HOST_NAME` (index 0): Hostname
- `STATUS` (index 1): Host state (ok, closed_Adm, closed_Full, unavail)
- `JL/U` (index 2): Job limit per user
- `MAX` (index 3): Maximum job slots
- `NJOBS` (index 4): Total jobs (including suspended)
- `RUN` (index 5): **Running jobs only** ← Used for monitoring
- `SSUSP` (index 6): System-suspended jobs
- `USUSP` (index 7): User-suspended jobs
- `RSV` (index 8): Reserved job slots

**Output Format (bhosts -l)**:
```
HOST: node800
STATUS          CPUF  JL/U    MAX  NJOBS    RUN  SSUSP  USUSP    RSV
ok             16.52     -     52     48     48      0      0      0

ADMIN ACTION COMMENT: "Scheduled maintenance (Monitoring requested by: admin)"
```

#### badmin hopen
**Purpose**: Open hosts for job scheduling

**Usage in LSF-WebManage**:
```bash
badmin hopen node800
badmin hopen node800 node801 node802
```

**Backend Implementation**:
```javascript
// In command.service.js
const openCommand = `badmin hopen ${hostname}`;
await executeShellCommand(openCommand);
```

**Success Output**:
```
Host <node800> is opened
```

#### badmin hclose / hopen
**Purpose**: Open/close hosts for maintenance

**Modern Usage (JavaScript)**:
```javascript
import { adminOpenHost, adminCloseHost } from './utils/lsfCommands.js';

await adminOpenHost('node800');  // Simple open
await adminCloseHost('node800', 'Maintenance reason', 'admin');  // Close with reason
```

**Command-Line Usage**:
```bash
badmin hopen node800
badmin hclose -C "Maintenance reason" node800
```

**Admin Comment**: The `-C` flag sets the admin action comment visible in `bhosts -l`. No JSON support for badmin commands.

### Job Management

#### bjobs
**Purpose**: Display job status and information

**Modern Usage (JavaScript)**:
```javascript
import { getUserJobStats, getUserJobs, queryBjobs } from './utils/lsfCommands.js';

// Get aggregated job stats by user (replaces awk parsing)
const stats = await getUserJobStats();
// Returns: { username: { total, running, pending }, ... }

// Get specific user's jobs
const jobs = await getUserJobs('alice', { state: 'run' });

// Custom query with JSON
const result = await queryBjobs({ 
  fields: ['user', 'stat', 'jobid'], 
  user: 'all' 
});
```

**Command-Line Usage**:
```bash
bjobs -o "user stat" -u all -json                      # JSON output
bjobs -o "user stat" -u all -noheader                  # Text output, no header
bjobs -u all -w                                         # Wide format (all fields)
bjobs -l                                                # Detailed format
```

**Job States**:
- `RUN`: Running
- `PEND`: Pending (waiting for resources)
- `SSUSP`: System-suspended
- `USUSP`: User-suspended
- `DONE`: Completed successfully
- `EXIT`: Exited with error

---

## LSF Status Values

### Host Status

| Status | Meaning | Action Required |
|--------|---------|-----------------|
| `ok` | Host operational and accepting jobs | None |
| `open` | Same as `ok` | None |
| `closed_Adm` | Administrator-closed for maintenance | Manual reopen when ready |
| `closed_Full` | At job capacity | Automatic (jobs complete) |
| `closed_Busy` | Load threshold exceeded | Automatic (load decreases) |
| `closed_Wind` | Window-based closure | Automatic (window ends) |
| `unavail` | Host unreachable/down | Investigate and repair |
| `unreach` | Unreachable by LSF | Check network/daemons |

### Job Status

| Status | Meaning | Counted In |
|--------|---------|-----------|
| `PEND` | Waiting for resources | NJOBS only |
| `RUN` | Actively running | NJOBS and RUN |
| `SSUSP` | System-suspended | NJOBS and SSUSP |
| `USUSP` | User-suspended | NJOBS and USUSP |
| `DONE` | Completed successfully | Historical only |
| `EXIT` | Exited with error | Historical only |
| `ZOMBI` | Zombie job (terminated abnormally) | NJOBS |

---

## Critical Implementation Details

### Running Jobs vs Total Jobs

**CRITICAL**: LSF-WebManage monitors **RUN column** (index 5), NOT NJOBS (index 4).

**Why This Matters**:
- **NJOBS** includes suspended jobs (SSUSP + USUSP)
- **RUN** counts only actively running jobs
- Suspended jobs can remain indefinitely
- Monitoring NJOBS caused hosts to never reach "empty" state

**October 2025 Fix**:
```javascript
// OLD (WRONG):
const columns = lines[1].trim().split(/\s+/);
const jobCount = parseInt(columns[4], 10);  // NJOBS - WRONG!

// NEW (CORRECT):
const columns = lines[1].trim().split(/\s+/);
const runningJobs = parseInt(columns[5], 10);  // RUN - CORRECT!
```

**Impact**:
- Before fix: Hosts with suspended jobs never completed monitoring
- After fix: Hosts correctly complete when running jobs reach 0

### 2-Week Monitoring Timeout

**Cluster Configuration**: Maximum job runtime is 2 weeks

**LSF-WebManage Timeout**: Matches cluster's max job runtime

```javascript
const MONITORING_TIMEOUT = 14 * 24 * 60 * 60 * 1000;  // 2 weeks
```

**Rationale**:
- Jobs cannot run longer than 2 weeks
- If monitoring hasn't completed in 2 weeks, manual intervention needed
- Prevents infinite monitoring of stuck hosts

---

## LSF Integration Architecture

```
LSF-WebManage Commands
    ↓
Command Service (command.service.js)
    ↓
Shell Execution (shell.js)
    ↓
LSF Commands (bhosts, badmin, bjobs)
    ↓
LSF Master Server
    ↓
Cluster Execution
```

### Command Mapping

**Location**: `src/server/utils/shell.js`

```javascript
// Check unavailable hosts
if (command.startsWith('check_unavailable_hosts')) {
  modifiedCommand = `bhosts -w | grep unavail || echo "No unavailable hosts found"`;
}

// Open hosts (via structured command in command.service.js)
const openCommand = `badmin hopen ${hostname}`;

// Close hosts (via structured command in command.service.js)  
const closeCommand = `badmin hclose -C "${reason}" ${hostname}`;

// Monitor host (parses RUN column)
const monitorCommand = `bhosts -w ${hostname}`;
const runningJobs = parseInt(columns[5], 10);
```

---

## LSF Daemons & Architecture

### Key LSF Components

**lim (Load Information Manager)**:
- Collects load and resource information
- Reports host status

**mbatchd (Master Batch Daemon)**:
- Accepts and queues batch jobs
- Manages job scheduling

**sbatchd (Server Batch Daemon)**:
- Dispatches jobs to execution hosts
- Monitors running jobs

**mbschd (Master Batch Scheduler)**:
- Makes scheduling decisions
- Implements policies and fair-share

**res (Remote Execution Server)**:
- Manages job execution on remote hosts
- Handles I/O redirection

### LSF Environment

**Profile Loading**:
```bash
source /opt/lsf/conf/profile.lsf
```

**Key Environment Variables**:
- `LSF_TOP`: LSF installation directory
- `LSF_CONFDIR`: Configuration directory
- `LSF_LOGDIR`: Log directory
- `LSF_ENVDIR`: Environment directory

### LSF Configuration Files

**lsf.conf**: Main configuration (cluster-wide settings)  
**lsf.shared**: Shared definitions (cluster name, host models)  
**lsf.cluster.<name>**: Cluster-specific parameters  
**lsb.params**: Batch system parameters  
**lsb.queues**: Queue definitions  
**lsb.users**: User and group configuration  
**lsb.hosts**: Host definitions

---

## LSF-WebManage Specific Patterns

### Host Closure for Monitoring

```javascript
// 1. Close host with attribution
const reason = `${userReason} (Monitoring requested by: ${user})`;
await executeShellCommand(`badmin hclose -C "${reason}" ${host}`);

// 2. Start 60-second interval checking
setInterval(async () => {
  const output = await executeShellCommand(`bhosts -w ${host}`);
  const lines = output.trim().split('\n');
  const columns = lines[1].trim().split(/\s+/);
  const runningJobs = parseInt(columns[5], 10);  // RUN column
  
  if (runningJobs === 0) {
    // Monitoring complete!
  }
}, 60000);
```

### GPU Host Detection

```javascript
// Get GPU-enabled hosts
const gpuHostsOutput = await executeShellCommand('bhosts -gpu -w');
const gpuHosts = parseGpuHosts(gpuHostsOutput);

// Query each GPU host via SSH
for (const host of gpuHosts) {
  const cmd = `ssh ${host} "nvidia-smi --query-gpu=index,utilization.gpu,memory.used,memory.free,memory.total --format=csv,noheader,nounits"`;
  const gpuData = await executeShellCommand(cmd);
}
```

### Job Queue Summary

```javascript
// Aggregate jobs by user with running/pending breakdown
const jobsOutput = await executeShellCommand(
  'bjobs -o "user stat" -u all -noheader | awk \'{ jobs[$1]++; if ($2 == "RUN") running[$1]++; else if ($2 == "PEND") pending[$1]++; } END { for (user in jobs) { printf "%-15s %-7d %-8d %-8d\\n", user, jobs[user], running[user]+0, pending[user]+0; } }\''
);
```

---

## LSF Permissions

### Required Permissions

**For LSF-WebManage Server**:
- Execute LSF user commands (`bhosts`, `bjobs`)
- Execute LSF admin commands (`badmin`)
- Read LSF configuration
- SSH access to compute nodes (for GPU checks)

**LSF Admin Group**:
- Typically configured in `lsb.users`
- LSF-WebManage users must be in admin group
- Check with: `badmin showconf`

### Permission Verification

```bash
# Check LSF access
bhosts -w

# Check admin access
badmin hclose node800
badmin hopen node800

# Check LSF configuration
badmin showconf
```

---

## Error Handling

### LSF Command Failures

**bhosts Not Found**:
```
Error: bhosts: command not found
Solution: Add LSF bin to PATH or source LSF profile
```

**Permission Denied**:
```
Error: User is not an LSF administrator
Solution: Add user to LSF admin group in lsb.users
```

**Host Not Found**:
```
Host <node999> is not used by any application cluster
Solution: Verify hostname spelling and LSF configuration
```

### Network Issues

**LSF Master Unreachable**:
```
Error: Cannot connect to LSF master
Solution: Check LSF daemons, network connectivity
```

**SSH Failures (GPU checks)**:
```
Error: ssh: connect to host node800 port 22: Connection refused
Solution: Verify SSH daemon running, network connectivity
```

---

## Best Practices

### Command Execution

1. **Validate Hostnames**: Check `bhosts` output before operating on hosts
2. **Include Attribution**: Always include user and reason for admin actions
3. **Parse Carefully**: Use column indices, not position (whitespace varies)
4. **Handle Timeouts**: LSF commands can be slow, use appropriate timeouts
5. **Buffer Size**: Large clusters need large buffers (50MB for bjobs)

### Monitoring

1. **Use RUN Column**: Never use NJOBS for monitoring completion
2. **Set Appropriate Timeouts**: Match cluster's maximum job runtime
3. **Check Initial State**: Verify host status before starting monitoring
4. **Handle Edge Cases**: Zero jobs, stuck jobs, suspended jobs

### Error Recovery

1. **Log All Commands**: Full command and output for debugging
2. **Graceful Degradation**: Continue on single host failure in batch ops
3. **Retry Logic**: Implement retries for transient LSF failures
4. **User Feedback**: Clear error messages for common issues

---

## LSF Resources

### Official Documentation
- [IBM Spectrum LSF Documentation](https://www.ibm.com/docs/en/spectrum-lsf)
- [Command Reference](https://www.ibm.com/docs/en/spectrum-lsf/10.1.0?topic=reference-command)
- [Quick Reference](https://www.ibm.com/docs/en/spectrum-lsf/10.1.0?topic=started-quick-reference)

### Additional Resources
- [bsub Command Reference](https://www.ibm.com/docs/en/spectrum-lsf/10.1.0?topic=reference-bsub)
- [bacct Documentation](https://www.ibm.com/docs/en/spectrum-lsf/10.1.0?topic=reference-bacct)
- [Wikipedia: IBM Spectrum LSF](https://en.wikipedia.org/wiki/IBM_Spectrum_LSF)

---

## Troubleshooting

### bhosts Shows Wrong Information

**Issue**: Host status doesn't match reality

**Solutions**:
1. Check LSF daemon status: `lsadmin limstartup` / `badmin hstartup`
2. Verify host is configured: `lsadmin showconf`
3. Check LSF logs: `$LSF_LOGDIR`
4. Restart LSF daemons if needed

### Jobs Not Showing

**Issue**: `bjobs -u all` returns empty

**Solutions**:
1. Verify mbatchd is running: `badmin showstatus`
2. Check user permissions: `bjobs` (without -u all)
3. Verify queue configuration: `bqueues`
4. Check LSF master connectivity

### Admin Commands Fail

**Issue**: `badmin hclose` returns permission error

**Solutions**:
1. Verify user is in LSF admin group
2. Check `lsb.users` configuration
3. Restart user session to pick up group changes
4. Contact LSF administrator

---

**Last Updated**: October 2025  
**LSF Version**: IBM Spectrum LSF 10.x  
**Critical Fix**: October 2025 - RUN column monitoring

