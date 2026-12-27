# Zabbix webhook media type

Before configuring, collect the HTTPS service origin, an API key (sent through a private channel), the permitted source IP, a test host and a maintenance window. Record the key label and expiry. Do not put the value in the action name, event text or logs.

## Configure a webhook media type

This example assumes a central webhook with the [central source policy](ZABBIX.md#choose-the-source-policy). Use a dedicated integration user and limit the action to reviewed problem triggers. Disable recovery, update and repeat operations for this action. Confirm the technical host name matches the LSF short name.

| Parameter | Value |
| --- | --- |
| `origin` | Installation origin, e.g. `https://manage.example.org` without a trailing slash |
| `key` | Protected secret macro for the integration key |
| `host` | `{HOST.HOST}` |
| `eventId` | `{EVENT.ID}` |

The following JavaScript expects the Zabbix webhook `value` and `HttpRequest` interface. It requests a manual drain only. It changes LSF state even when run through the media type test dialog.

```javascript
var input = JSON.parse(value);
if (!/^https:\/\/[^/?#@]+$/.test(input.origin) || !input.key ||
    !/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(input.host) ||
    !/^[0-9]+$/.test(input.eventId)) {
    throw 'Check origin, credential, host and event ID';
}
var http = new HttpRequest();
http.addHeader('Content-Type: application/json');
http.addHeader('X-API-Key: ' + input.key);
var response = http.post(input.origin + '/api/zabbix/monitor', JSON.stringify({
    host: input.host,
    reason: 'Zabbix event ' + input.eventId,
    user: 'zabbix',
    reboot: false,
    reopen: false
}));
if (http.getStatus() !== 200) {
    throw 'Maintenance request returned HTTP ' + http.getStatus();
}
var result = JSON.parse(response);
if (!result.success || !result.sessionId) {
    throw 'No monitoring session returned';
}
return JSON.stringify({sessionId: result.sessionId, host: result.host});
```

The webhook returns a session ID on acceptance. It does not confirm the maintenance outcome. Disable automatic resubmission after a conflict, service error or lost response. Inspect the existing session, LSF and any controller workflow before deciding whether to retry. See [requests and outcomes](ZABBIX.md#requests-and-outcomes).

## Acceptance and recovery

1. Run the [read-only probes](ZABBIX-QUICK-START.md) from the sender. Verify TLS trust and ensure disallowed sources fail.
2. Choose a disposable host with no active maintenance or pending Tower job. Send one problem event and record the returned session ID.
3. Confirm the administrative close, event ID in the reason and a single session. Check `GET /api/zabbix/status/<host>` and the Monitoring timeline. At zero running jobs the host should stay closed.
4. Verify host health and explicitly reopen it. Confirm recovery does not submit a new request.
5. If delivery is ambiguous, disable the action, inspect LSF and active automation, then reconcile before retrying. Revoke the key if misplaced. For automatic reboot, separately qualify the [Tower workflow](MONITORING.md#tower-workflow) before changing the flags.
