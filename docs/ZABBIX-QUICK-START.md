> This is the quick-start. The canonical integration reference is [zabbix-integration.md](zabbix-integration.md).

# Zabbix Integration - Quick Start Guide

## 🚀 Quick Setup

### 1. Generate and Set API Key

Option A (recommended): Generate via admin API (requires local admin session):
```bash
curl -X POST http://localhost:3001/api/zabbix/keys \
  -H "Content-Type: application/json" \
  -b "connect.sid=YOUR_SESSION_COOKIE" \
  -d '{"label":"zabbix-prod"}'
```

Option B (manual): Generate and set in environment:
```bash
# Generate secure API key
openssl rand -hex 32

# Set environment variable on production server
export ZABBIX_API_KEY="your-generated-key"
```

### 2. Restart Service
```bash
systemctl restart lsf-webmanage.service lsf-webmanage
```

### 3. Test API
```bash
curl http://localhost:3001/api/zabbix/health \
  -H "X-API-Key: your-api-key"
```

Expected response:
```json
{
  "success": true,
  "service": "zabbix-integration",
  "status": "operational"
}
```

## 📡 Trigger Host Monitoring

### Basic Usage
```bash
curl -X POST http://localhost:3001/api/zabbix/monitor \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_KEY" \
  -d '{
    "host": "node132",
    "reason": "Zabbix Alert: Memory usage critical"
  }'
```

### JSON Format
```json
{
  "host": "node132",              # Required: hostname
  "reason": "Why monitoring",   # Required: reason
  "reboot": true,               # Optional: default true
  "reopen": true,               # Optional: default true (only applies if reboot is true)
  "user": "zabbix"              # Optional: default "zabbix"
}
```

### Response
```json
{
  "success": true,
  "message": "Monitoring started for host node132 with reboot enabled",
  "sessionId": "monitor_...",
  "host": "node132",
  "status": "monitoring_started"
}
```

## 📊 Check Status

```bash
curl http://localhost:3001/api/zabbix/status/node132 \
  -H "X-API-Key: YOUR_KEY"
```

## 🔧 Common Use Cases

### 1. Auto-remediate Memory Issues
```json
{
  "host": "node400",
  "reason": "Zabbix Alert: Memory usage > 95% for 10 minutes",
  "reboot": true
}
```

### 2. Handle Hung Processes (No Reboot)
```json
{
  "host": "node401",
  "reason": "Zabbix Alert: High load average - Investigating",
  "reboot": false
}
```

### 3. Reboot but Keep Closed
```json
{
  "host": "node402",
  "reason": "Zabbix Alert: Reboot required, manual checks after",
  "reboot": true,
  "reopen": false
}
```

### 4. Network Issues
```json
{
  "host": "node402",
  "reason": "Zabbix Alert: Network interface errors detected",
  "reboot": true
}
```

## 🛡️ Security

- **HTTPS Only**: Always use HTTPS
- **Keep API Key Secret**: Never expose in logs/code
- **Rate Limit**: 100 requests/minute
- **IP Whitelist**: Recommended for production

## 🔍 Monitoring Workflow

```
Zabbix Alert → API Call → Close Host → Monitor Jobs → 
  → Jobs Complete → Reboot (if enabled) → Reopen Host (if enabled) → Done
```

**Timeline:**
- Check interval: 60 seconds
- Max duration: 2 weeks
- Reopen delay after reboot callback: default 6 minutes (configurable)
- Monitoring timeout: `MONITORING_TIMEOUT_MS` (default 14 days); no fixed callback timer

## 0. Enable the integration

Set `ZABBIX_ENABLED=true` and `ZABBIX_API_KEY` in `.env`; without the flag the
`/api/zabbix/*` endpoints answer 503. `ZABBIX_REQUIRE_HOST_SELF` defaults to
`true` (the request must come from the monitored host); set it to `false` when a
central Zabbix server calls the API.

## 📝 Zabbix Webhook Setup

**Media Type (Webhook):**
```javascript
var req = new HttpRequest();
req.addHeader('Content-Type: application/json');
req.addHeader('X-API-Key: YOUR_API_KEY');

var response = req.post(
    'http://localhost:3001/api/zabbix/monitor',
    JSON.stringify({
        host: value,
        reason: 'Zabbix: ' + subject,
        reboot: true,
        reopen: true
    })
);
return response;
```

**Macros:**
- `{HOST.NAME}` → host
- `{TRIGGER.NAME}` → reason

## ❌ Error Codes

| Code | Meaning | Solution |
|------|---------|----------|
| 401 | Missing API key | Add X-API-Key header |
| 403 | Invalid API key | Check API key value |
| 400 | Bad request | Check JSON format |
| 429 | Rate limit | Slow down requests |
| 500 | Server error | Check logs |

## 🐛 Troubleshooting

### Test Connection
```bash
curl -v http://localhost:3001/api/zabbix/health \
  -H "X-API-Key: YOUR_KEY"
```

### Check Logs
```bash
tail -f /var/log/lsf-webmanage/manage.log | grep -i zabbix
```

### View Active Monitoring
```bash
curl http://localhost:3001/api/zabbix/health \
  -H "X-API-Key: YOUR_KEY" | jq '.stats'
```

## 📞 Support

- **Logs**: `/var/log/lsf-webmanage/manage.log`
- **Email**: `admin@example.com`
- **Docs**: `/docs/zabbix-integration.md`

## ✅ Checklist for Zabbix Admin

- [ ] Generate secure API key
- [ ] Set `ZABBIX_API_KEY` environment variable
- [ ] Restart lsf-webmanage service
- [ ] Test health endpoint
- [ ] Create Zabbix webhook media type
- [ ] Configure Zabbix action
- [ ] Test with one host
- [ ] Monitor email notifications
- [ ] Document API key location (securely)
- [ ] Set up monitoring for API errors

---

**Last Updated**: February 2026
