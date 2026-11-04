# Zabbix Integration API Documentation

## Overview

This API enables Zabbix to automatically trigger host monitoring and reboots when issues are detected. The system will:
1. Close the problematic host
2. Monitor it until all running jobs complete
3. Reboot the host (if enabled)
4. Reopen the host automatically

## Authentication

All API endpoints require API key authentication via the `X-API-Key` header.

### Setting Up API Key

The API key can be configured in two ways:

1. **Environment Variable** (Recommended for production):
```bash
export ZABBIX_API_KEY="your-secure-random-api-key-here"
```

2. **Admin API Key Generation** (Recommended for operations):
Generate a key via the admin-only endpoint (requires local admin session auth):
```bash
POST /api/zabbix/keys
Content-Type: application/json

{
  "label": "zabbix-prod",
  "expiresAt": "2026-12-31T00:00:00.000Z"
}
```

Response includes the generated key:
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

3. **Configuration File** (Development only):
Edit `src/server/config/server.config.js`:
```javascript
zabbix: {
  apiKey: 'your-secure-api-key'
}
```

### Generating a Secure API Key

```bash
# Generate a secure random API key (64 characters)
openssl rand -hex 32
```

## API Endpoints

### 0. Manage API Keys (Admin Only)

**Generate Key:** `POST /api/zabbix/keys`

**Description:** Create and persist a new API key (stored in `data/zabbix-keys.json`).

**Request Body (optional):**
```json
{
  "label": "zabbix-prod",
  "expiresAt": "2026-12-31T00:00:00.000Z"
}
```

**Success Response (201):**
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

**List Keys (masked):** `GET /api/zabbix/keys`

**Success Response (200):**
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

### 1. Trigger Host Monitoring

**Endpoint:** `POST /api/zabbix/monitor`

**Description:** Close a host and start monitoring it. When all running jobs complete, the host will be rebooted (if enabled) and reopened.

**Headers:**
```
Content-Type: application/json
X-API-Key: your-api-key-here
```

**Request Body:**
```json
{
  "host": "node132",
  "reason": "Zabbix Alert: High memory usage detected",
  "reboot": true,
  "reopen": true,
  "user": "zabbix"
}
```

**Parameters:**
- `host` (string, required): Hostname to monitor (e.g., "node132", "login09")
- `reason` (string, required): Reason for monitoring (will be logged and displayed)
- `reboot` (boolean, optional): Enable reboot after jobs complete (default: true)
- `reopen` (boolean, optional): Reopen host after reboot (default: true). Only applies if `reboot` is true.
- `user` (string, optional): User attribution for logging (default: "zabbix")

**Success Response (200):**
```json
{
  "success": true,
  "message": "Monitoring started for host node132 with reboot enabled",
  "sessionId": "monitor_1729094567890_abc123xyz",
  "host": "node132",
  "status": "monitoring_started",
  "reboot": true,
  "reopen": true,
  "duration_ms": 245
}
```

**Error Responses:**

400 Bad Request - Missing or invalid parameters:
```json
{
  "error": "Bad Request",
  "message": "Missing or invalid \"host\" field. Must be a string."
}
```

401 Unauthorized - Missing API key:
```json
{
  "error": "Unauthorized",
  "message": "API key is required. Provide X-API-Key header."
}
```

403 Forbidden - Invalid API key:
```json
{
  "error": "Forbidden",
  "message": "Invalid API key"
}
```

429 Too Many Requests - Rate limit exceeded:
```json
{
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. Max 100 requests per minute."
}
```

500 Internal Server Error - Operation failed:
```json
{
  "error": "Internal Server Error",
  "message": "Failed to close host node132: Host not found",
  "host": "node132",
  "status": "failed"
}
```

### 2. Check Monitoring Status

**Endpoint:** `GET /api/zabbix/status/:host`

**Description:** Get the current monitoring status for a specific host.

**Headers:**
```
X-API-Key: your-api-key-here
```

**Example:** `GET /api/zabbix/status/node132`

**Success Response (200):**

Host is being monitored:
```json
{
  "success": true,
  "host": "node132",
  "monitoring": {
    "active": true,
    "sessionId": "monitor_1729094567890_abc123xyz",
    "startTime": "2026-01-15T10:30:00.000Z",
    "lastCheckTime": "2026-01-15T10:45:00.000Z",
    "jobCount": 5,
    "status": "active",
    "shouldReboot": true,
    "shouldReopen": true,
    "user": "zabbix",
    "reason": "Zabbix Alert: High memory usage detected"
  }
}
```

Host is not being monitored:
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

### 3. Service Health Check

**Endpoint:** `GET /api/zabbix/health`

**Description:** Check the health and statistics of the Zabbix integration service.

**Headers:**
```
X-API-Key: your-api-key-here
```

**Success Response (200):**
```json
{
  "success": true,
  "service": "zabbix-integration",
  "status": "operational",
  "timestamp": "2026-01-15T10:30:00.000Z",
  "stats": {
    "activeSessions": 5,
    "completedSessions": 42,
    "failedSessions": 2,
    "totalSessions": 49
  }
}
```

## Usage Examples

### cURL Examples

#### Trigger Monitoring with Reboot
```bash
curl -X POST http://localhost:3001/api/zabbix/monitor \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key-here" \
  -d '{
    "host": "node132",
    "reason": "Zabbix Alert: High memory usage - Over 95% for 10 minutes"
  }'
```

#### Trigger Monitoring without Reboot
```bash
curl -X POST http://localhost:3001/api/zabbix/monitor \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key-here" \
  -d '{
    "host": "node132",
    "reason": "Zabbix Alert: Temporary issue - No reboot needed",
    "reboot": false
  }'
```

#### Trigger Monitoring with Reboot but Keep Host Closed
```bash
curl -X POST http://localhost:3001/api/zabbix/monitor \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your-api-key-here" \
  -d '{
    "host": "node132",
    "reason": "Zabbix Alert: Reboot required, keep closed for maintenance",
    "reboot": true,
    "reopen": false
  }'
```

#### Check Monitoring Status
```bash
curl http://localhost:3001/api/zabbix/status/node132 \
  -H "X-API-Key: your-api-key-here"
```

#### Check Service Health
```bash
curl http://localhost:3001/api/zabbix/health \
  -H "X-API-Key: your-api-key-here"
```

### Test Script

A simple smoke test script is available at `scripts/test-zabbix-api.sh` to validate authentication, health, status, and request formatting.

### Python Example

```python
import requests

# Configuration
API_BASE_URL = "http://localhost:3001/api/zabbix"
API_KEY = "your-api-key-here"

headers = {
    "Content-Type": "application/json",
    "X-API-Key": API_KEY
}

def trigger_host_monitoring(hostname, reason, reboot=True):
    """Trigger monitoring for a host"""
    url = f"{API_BASE_URL}/monitor"
    payload = {
        "host": hostname,
        "reason": reason,
        "reboot": reboot
    }
    
    response = requests.post(url, json=payload, headers=headers)
    response.raise_for_status()
    return response.json()

def check_monitoring_status(hostname):
    """Check monitoring status for a host"""
    url = f"{API_BASE_URL}/status/{hostname}"
    response = requests.get(url, headers=headers)
    response.raise_for_status()
    return response.json()

# Example usage
if __name__ == "__main__":
    # Trigger monitoring
    result = trigger_host_monitoring(
        hostname="node132",
        reason="Zabbix Alert: High memory usage detected"
    )
    print(f"Monitoring started: {result['sessionId']}")
    
    # Check status
    status = check_monitoring_status("node132")
    if status['monitoring']['active']:
        print(f"Host has {status['monitoring']['jobCount']} running jobs")
```

### Zabbix Action Configuration

To integrate with Zabbix actions:

1. **Create a Media Type** (Webhook):
   - Name: `Host Management System`
   - Type: `Webhook`
   - Script:
```javascript
var req = new HttpRequest();
req.addHeader('Content-Type: application/json');
req.addHeader('X-API-Key: YOUR_API_KEY_HERE');

var payload = {
    host: value,  // Zabbix macro: {HOST.NAME}
    reason: 'Zabbix Alert: ' + subject,  // Zabbix macro: {TRIGGER.NAME}
    reboot: true,
    reopen: true,
    user: 'zabbix'
};

var response = req.post(
    'http://localhost:3001/api/zabbix/monitor',
    JSON.stringify(payload)
);

return response;
```

2. **Configure Action**:
   - Go to: Configuration → Actions → Trigger actions → Create action
   - Name: "Auto-remediate host issues"
   - Conditions: Set your trigger conditions
   - Operations:
     - Send to Users: (select admin user)
     - Send only to: Host Management System
     - Custom message:
       - Subject: `{TRIGGER.NAME}`
       - Message: `{HOST.NAME}`

## Rate Limiting

- **Limit:** 100 requests per minute per API key
- **Reset:** Rolling 60-second window
- **Response:** 429 Too Many Requests

## Security Considerations

1. **Keep API Key Secret**: Never commit the API key to version control
2. **Use HTTPS**: Always use HTTPS in production
3. **Rotate Keys**: Periodically rotate API keys
4. **Monitor Usage**: Check logs for unauthorized access attempts
5. **IP Whitelisting**: Consider implementing IP whitelisting for Zabbix servers
6. **Self-Host Enforcement** (optional): When enabled, `/api/zabbix/monitor` only accepts requests originating from the target host’s IP.

## Workflow

When you trigger monitoring:

1. **Host Closed**: The host is immediately closed with the provided reason
   - If the host is already `closed_Adm`, the existing admin comment is preserved.
2. **Monitoring Started**: System checks running jobs every 60 seconds
3. **Wait for Completion**: Monitors until all running jobs finish (ignoring suspended jobs)
4. **Reboot** (if enabled): Triggers Ansible Tower reboot workflow
5. **Reopen** (if enabled): Host is automatically reopened after reboot completes and LSF delay elapses (default: 6 minutes)
6. **Notification**: Email notification sent with completion status

## Monitoring Duration

- **Check Interval**: 60 seconds
- **Maximum Duration**: 2 weeks (after which monitoring times out)
- **Monitoring timeout**: `MONITORING_TIMEOUT_MS` (default 14 days); Tower callbacks resume the session sooner

## Troubleshooting

### API Key Not Working
```bash
# Test API key authentication
curl http://localhost:3001/api/zabbix/health \
  -H "X-API-Key: your-api-key" \
  -v
```

### Check Service Status
```bash
# On production server
pm2 status lsf-webmanage
journalctl -u lsf-webmanage.service -f lsf-webmanage --lines 50
```

### View Monitoring Logs
```bash
# Check application logs
tail -f /var/log/lsf-webmanage/manage.log
```

## Support

For issues or questions:
- Check logs: `/var/log/lsf-webmanage/manage.log`
- Email recipient: `admin@example.com`
- Contact: HPC Admin Team

## Changelog

### Version 1.1.0 (2026-02-10)
- Updated monitoring timeout documentation to 2 weeks
- Updated reopen timing documentation to configured LSF delay (default 6 minutes)

### Version 1.0.0 (2025-10-16)
- Initial release
- Added `/monitor` endpoint for triggering host monitoring
- Added `/status/:host` endpoint for checking monitoring status
- Added `/health` endpoint for service health checks
- Implemented API key authentication
- Implemented rate limiting (100 req/min)
- Added automatic reboot support via Ansible Tower
