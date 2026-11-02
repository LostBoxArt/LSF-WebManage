# Troubleshooting Guide

## Overview

This guide covers common issues, their causes, and solutions for the LSF-WebManage system. Issues are organized by category for easy navigation.

---

## Table of Contents

1. [Authentication Issues](#authentication-issues)
2. [Auto-Refresh Problems](#auto-refresh-problems)
3. [Monitoring Issues](#monitoring-issues)
4. [Notification Problems](#notification-problems)
5. [LSF Integration Issues](#lsf-integration-issues)
6. [Build & Deployment Issues](#build--deployment-issues)
7. [Performance Problems](#performance-problems)
8. [Network & Connectivity](#network--connectivity)

---

## Authentication Issues

### Cannot Log In

**Symptoms**: Login fails with "Invalid credentials" error

**Possible Causes**:
1. Incorrect username or password
2. User not in the configured `ADMIN_GROUP` group
3. LDAP connectivity issues
4. Local admin configuration incorrect

**Solutions**:

**Verify Group Membership**:
```bash
id -Gn username | grep -qw "$ADMIN_GROUP" && echo "In group" || echo "Not in group"
```

**Test LDAP Authentication Manually**:
```bash
echo "password" | su username -c "exit"
```

**Check Server Logs**:
```bash
tail -f /var/log/lsf-webmanage/manage.log | grep -i auth
```

**Verify Local Admin**:
```bash
node --env-file=.env src/server/index.js  # then:
grep '^WEB_MANAGE_LOCAL_ADMIN_' .env
npm run setup-admin -- 'your-password'
cat src/config/localAuth.js
```

### Session Expires Immediately

**Symptoms**: Logged out immediately after login

**Possible Causes**:
1. Session secret mismatch
2. Cookie configuration issue
3. System time mismatch
4. Reverse proxy stripping cookies

**Solutions**:

**Check Session Configuration**:
```javascript
// In server.config.js
session: {
  secret: 'your-secret-key',  // Must be consistent
  cookie: {
    secure: false,  // Set true only with HTTPS
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000
  }
}
```

**Verify System Time**:
```bash
date
# Ensure server and client times are synchronized
```

### "Access Denied - Not in Required Group"

**Symptoms**: Login succeeds but access denied message appears

**Cause**: User authenticated but not in `admins` group

**Solution**:
```bash
# Add user to admin group (requires root)
usermod -a -G admins username

# Verify
id username
```

---

## Auto-Refresh Problems

### Endless Refresh Loop

**Symptoms**: Page refreshes continuously without stopping

**Cause**: Auto-refresh triggering without proper guards (Fixed in October 2025)

**Solution**: Verify you're using the fixed `useAutoRefresh` hook

**Check**:
```typescript
// In useAutoRefresh.ts
if (!enabled || !hasInitialCheck || isExecuting) {
  clearRefreshInterval();
  return;
}
```

**Workaround**: Disable and re-enable auto-refresh

### Auto-Refresh Not Working

**Symptoms**: Auto-refresh checkbox enabled but no refreshing occurs

**Possible Causes**:
1. No initial manual check performed
2. Component execution state stuck
3. Interval not set up properly

**Solutions**:

**Perform Initial Check**:
- Must manually trigger check before enabling auto-refresh
- Check `hasInitialCheck` state is true

**Reset Component State**:
- Navigate away and back
- Refresh page
- Disable/enable auto-refresh

### Refresh Interval Too Fast/Slow

**Expected**:
- Default interval is 90 seconds
- Effective minimum interval is 30 seconds even if a lower value is requested

**Verify**:
```typescript
// In useAutoRefresh.ts
interval = 90000  // 90 seconds default
Math.max(interval, 30000) // enforced minimum
```

**Note**:
- The loop is intentionally non-overlapping: the next refresh is scheduled only after the current one settles.
- On refresh failure, the loop stops instead of retrying blindly.

---

## Monitoring Issues

### Host Never Completes Monitoring

**Symptoms**: Host monitoring runs indefinitely, never completes

**Possible Causes**:
1. Suspended jobs (before October 2025 fix)
2. Stuck jobs
3. Timeout reached (2 weeks)

**Solutions**:

**Check Current Job Status**:
```bash
bhosts -w hostname
# Look at RUN column (index 5), not NJOBS
```

**Verify Monitoring State**:
```bash
cat data/monitoring-state.json | jq
```

**Check for Suspended Jobs**:
```bash
bjobs -u all -m hostname | grep SUSP
```

**Force Restart Monitoring** (if stuck):
```javascript
// Via API or code
hostMonitoringManager.startMonitoring(
  'hostname',
  'admin',
  'Restart stuck session',
  true,   // shouldReboot
  true    // forceRestart
);
```

### Monitoring Timeout

**Symptoms**: Monitoring times out after 2 weeks

**Cause**: Jobs haven't completed within maximum cluster runtime

**Solution**:

**Check Final State**:
```bash
bhosts -w hostname
```

**Manual Intervention**:
1. Investigate long-running jobs
2. Consider killing stuck jobs
3. Restart monitoring if appropriate
4. Manually reopen host if maintenance complete

### Tower Reboot Fails

**Symptoms**: Automated reboot via Tower doesn't complete

**Possible Causes**:
1. Tower API credentials invalid
2. Workflow template missing
3. Network connectivity issues
4. Callback URL unreachable
5. Callback timeout (15 minutes)

**Solutions**:

**Verify Tower Configuration**:
```javascript
// In server.config.js
tower: {
  enabled: true,
  baseUrl: 'https://tower.example.com',
  workflowTemplateId: 14,
  token: 'valid-token-here'
}
```

**Test Tower API**:
```bash
curl -k -H "Authorization: Bearer YOUR_TOKEN" \
  https://tower.example.com/api/controller/v2/workflow_job_templates/<id>/
```

**Check Callback Endpoint**:
```bash
curl http://localhost:3001/api/health/tower/callback/health
```

**Important behavior under heavy Tower load**:
- Tower workflows can remain `pending` or `waiting` for a long time when the template is serialized or the queue is saturated.
- LSF-WebManage now reconciles rebooting sessions against Tower job state directly, so a late callback should no longer cause a false `timeout` result by itself.
- If a host remains `rebooting`, inspect the stored Tower job ID and query the workflow state before taking manual action.

**Review Logs**:
```bash
tail -f /var/log/lsf-webmanage/manage.log | grep -i tower
```

---

## Notification Problems

### Notification Spam

**Symptoms**: Too many notifications being sent

**Possible Causes**:
1. Batching disabled
2. Monitoring check interval too short
3. Every action triggering notifications

**Solutions**:

**Enable Batching**:
```javascript
// In notificationConfig.js
global: {
  batching: {
    enabled: true,
    delay: 1000,
    maxBatchSize: 10
  }
}
```

**Adjust Batch Windows**:
```javascript
// Increase batch windows for NORMAL priority
actionOverrides: {
  'check_host': {
    batching: true,
    batchWindow: 300000  // 5 minutes
  }
}
```

**Exclude Actions**:
```javascript
notificationTypes: {
  ACTION: {
    conditions: {
      excludeActions: ['check_host', 'check_jobs']
    }
  }
}
```

### Webhooks Not Working

**Symptoms**: Webhook endpoints not receiving notifications

**Solutions**:

**Enable Webhooks**:
```javascript
// In server.config.js
webhook: {
  enabled: true,
  urls: ['http://your-endpoint']
}
```

**Test Endpoint**:
```bash
curl -X POST http://your-endpoint \
  -H "Content-Type: application/json" \
  -d '{"test":"message"}'
```

**Check Firewall**:
```bash
# Verify outbound connections allowed
telnet your-endpoint 80
```

---

## LSF Integration Issues

### "bhosts: command not found"

**Symptoms**: LSF commands fail with command not found

**Cause**: LSF not in PATH

**Solutions**:

**Add LSF to PATH**:
```bash
export PATH=$PATH:/opt/lsf/bin
```

**Source LSF Profile**:
```bash
source /opt/lsf/conf/profile.lsf
```

**Permanent Fix** (add to server startup):
```bash
# In systemd service file or init script
Environment="PATH=/opt/lsf/bin:$PATH"
```

### LSF Permission Denied

**Symptoms**: `badmin` commands fail with permission denied

**Cause**: User not in LSF admin group

**Solutions**:

**Verify LSF Admin Group**:
```bash
badmin showconf | grep -i admin
```

**Check User Groups**:
```bash
id username
```

**Add to LSF Admin Group**:
Edit `/opt/lsf/conf/lsbatch/cluster_name/configdir/lsb.users`

### Wrong Job Counts

**Symptoms**: Monitoring shows wrong number of jobs

**Cause**: Monitoring NJOBS instead of RUN column (fixed October 2025)

**Verify Fix**:
```javascript
// In hostMonitoringManager.js
const runningJobs = parseInt(columns[5], 10);  // RUN column
```

**Manual Check**:
```bash
bhosts -w hostname
# Compare NJOBS (column 4) vs RUN (column 5)
```

### GPFS Action Shows "No output yet" In GUI

**Symptoms**: GPFS action spinner completes, but output panel stays empty or only shows placeholder text.

**Likely Cause**: GPFS command wrote response details to stderr, and stderr was not surfaced previously.

**Current Behavior**:
- `manage_gpfs` commands now capture both output streams (`2>&1`) in `src/server/utils/shell.js`.
- Backend error responses include stderr/stdout details when command execution fails.
- GUI shows either command output, explicit error text, or `Command completed with no output.`.

**Checks**:
```bash
# Local repo verification
npx vitest run tests/server/shell.test.js tests/server/commands.routes.test.js
```

```bash
# Production logs while reproducing the GPFS action
tail -f /var/log/lsf-webmanage/manage.log | grep -i gpfs
```

### GPFS Health Remains Loading

**Symptoms**: The GPFS health view never finishes loading.

**Cause**: `mmhealth node show -N all` waits for every GPFS node. One unreachable node can otherwise block the complete cluster response.

**Current Behavior**:
- GPFS shell commands are bounded to 30 seconds.
- The GUI refresh is bounded separately and clears its loading state.
- The UI reports that one or more nodes may be unreachable instead of remaining stuck.

**Checks**:
```bash
mmhealth node show -N <node>
ssh -o ConnectTimeout=5 <node> hostname
```

---

## Build & Deployment Issues

### Build Fails

**Symptoms**: `npm run build` fails with errors

**Common Causes**:

**PostCSS Configuration**:
```bash
# Error: Cannot find module 'postcss-import'
npm install postcss-import postcss-nesting --save-dev
```

**TypeScript Errors**:
```bash
# Run type check
npx tsc --noEmit
```

**Vite Build Errors**:
```bash
# Clear cache and rebuild
rm -rf node_modules/.vite dist
npm install
npm run build
```

### File Ownership Issues

**Symptoms**: Files owned by root instead of webmanage

**Cause**: Build process running as root

**Solution**:
```bash
# Run postbuild script
npm run build

# Or manually
chown -R webmanage:webmanage dist/
```

### Dependencies Out of Date

**Symptoms**: Vulnerabilities or compatibility issues

**Solution**:
```bash
# Run maintenance script
npm run maintenance

# Or manually
npm audit fix
npm run update-browsers
```

---

## Performance Problems

### Slow Page Load

**Possible Causes**:
1. Large bundle size
2. Unoptimized images
3. Too many API calls
4. Slow LSF commands

**Solutions**:

**Check Bundle Size**:
```bash
npm run build
# Review dist/ directory size
```

**Optimize Images**:
```bash
# Use appropriate formats and sizes
# Compress images before deployment
```

**Reduce API Calls**:
- Implement caching
- Batch requests
- Use pagination

### High Memory Usage

**Symptoms**: Server process using excessive memory

**Possible Causes**:
1. Memory leaks in monitoring sessions
2. Large log files in memory
3. Too many concurrent sessions

**Solutions**:

**Check Memory Usage**:
```bash
ps aux | grep node
```

**Limit Monitoring Sessions**:
```javascript
const MAX_MONITORING_SESSIONS = 100;  // In hostMonitoringManager.js
```

**Restart Server Periodically**:
```bash
# Set up log rotation and server restart schedule
```

---

## Network & Connectivity

### API Returns 503 (Apache) / Backend Crash Loop

**Symptoms**:
- `http://localhost:3001/api/health` returns `503 Service Unavailable`
- `lsf-webmanage.service` shows restarts
- `journalctl -u lsf-webmanage.service` contains `SQLITE_BUSY: database is locked`
- A brief `503` can also happen immediately after a healthy restart while Apache/backend warm up

**Most likely cause**:
- Session SQLite DB is configured on an NFS mount, which can break SQLite locking.

**Also possible**:
- The service was just restarted and Apache hit it before the backend finished binding/initializing.

**Confirm**:
```bash
# Service restart/fail loop
systemctl status lsf-webmanage.service --no-pager -n 50
journalctl -u lsf-webmanage.service -n 120 --no-pager | grep -n 'SQLITE_BUSY'

# Current session DB location
systemctl show lsf-webmanage.service -p Environment --no-pager | tr ' ' '\n' | grep '^SESSION_DB_DIR='

# Check filesystem type for that path
df -T /var/log/lsf-webmanage /var/lib/lsf-webmanage
findmnt -T /var/lib/lsf-webmanage
```

**Fix**:
```bash
# Use local disk for SQLite session DB
mkdir -p /var/lib/lsf-webmanage
chown webmanage:webmanage /var/lib/lsf-webmanage
chmod 770 /var/lib/lsf-webmanage

mkdir -p /etc/systemd/system/lsf-webmanage.service.d
cat >/etc/systemd/system/lsf-webmanage.service.d/session-db.conf <<'CONF'
[Service]
# .env values win over drop-in Environment= lines; set it in .env instead
# SESSION_DB_DIR=/var/lib/lsf-webmanage
CONF

systemctl daemon-reload
systemctl restart lsf-webmanage.service
```

**Verify**:
```bash
systemctl is-active lsf-webmanage.service
ss -ltnp | grep ':3001'
curl -sSI http://127.0.0.1:3001/api/health | head -n 1
curl -ksSI http://localhost:3001/api/health | head -n 1
```

If the public endpoint returns `503` immediately after a restart but `systemctl status lsf-webmanage.service` is healthy, wait a few seconds and check again before treating it as a crash loop.

### Production Deploy Restart Fails With "Interactive authentication required"

**Symptoms**:
- Deploy script builds successfully
- Restart step fails with `Interactive authentication required`

**Cause**:
- `systemctl restart lsf-webmanage.service` is being run in a non-interactive SSH context and polkit/systemd rejects it.

**Fix**:
```bash
ssh -tt root@localhost 'systemctl restart lsf-webmanage.service'
ssh root@localhost 'systemctl status lsf-webmanage.service --no-pager -n 30'
```

**Follow-up verification**:
```bash
ssh root@localhost 'curl -sk http://localhost:3001/api/health/ && echo && curl -sk http://localhost:3001/api/health/ready'
```

### Cannot Connect to API

**Symptoms**: TUI or external tools can't reach API

**Solutions**:

**Test API Health**:
```bash
curl http://localhost:3001/api/health
```

**Check Firewall**:
```bash
# Verify port 3001 open
netstat -tlnp | grep 3001
```

**Verify SSL Certificate**:
```bash
openssl s_client -connect localhost:443
```

### SSH Failures (GPU Checks)

**Symptoms**: GPU status checks fail

**Cause**: SSH connections to compute nodes failing

**Solutions**:

**Test SSH**:
```bash
ssh node800 "nvidia-smi"
```

**Check SSH Keys**:
```bash
# Ensure server has SSH keys for password-less access
ls -la ~/.ssh/
```

**Verify Host Reachability**:
```bash
ping node800
```

---

## Getting Help

### Log Files

**Main Application Log**:
```bash
/var/log/lsf-webmanage/manage.log
```

**Error Log**:
```bash
/var/log/lsf-webmanage/error.log
```

**TUI Log**:
```bash
TUI/bin/manage-cli.log
```

### Debug Mode

**Enable Debug Logging**:
```bash
LOG_LEVEL=DEBUG npm start
```

**Frontend Debug**:
```javascript
// Check browser console for:
[AutoRefresh] messages
[Command Hook] messages
[DEBUG] messages
```

### Diagnostic Commands

```bash
# Check system status
curl http://localhost:3001/api/health

# Check monitoring state
cat data/monitoring-state.json | jq

# Check active sessions
cat data/monitoring-history.json | jq | tail -20

# Check LSF status
bhosts -w
bjobs -u all

# Check server process
ps aux | grep node

# Check disk space
df -h /var/log/lsf-webmanage
```

### Reporting Issues

When reporting issues, include:
1. Error message (exact text)
2. Steps to reproduce
3. Relevant log entries
4. System configuration
5. Recent changes

---

**Last Updated**: February 2026  
**Major Fixes**: Auto-refresh (October 2025), Monitoring RUN column (October 2025)
