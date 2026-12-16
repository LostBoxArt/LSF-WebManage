# Notifications and audit history

## Route events

The default policy uses email for host actions, changes in availability, alerts and errors. Informational events have no default destination. Global batching is disabled. An availability transition can cover several hosts. A drain completion is distinct from the request that started it.

| Event | Default priority or override | What to verify |
| --- | --- | --- |
| Open or close | Normal | Operator, host list, result and reason |
| Maintenance completion | High | Final state, reboot result and intended reopen behavior |
| Unavailable host | Critical | First transition, affected nodes and scheduler state |
| Recovered host | High | Return to availability and remaining incidents |
| Error | High | Correlate with detailed logs |

## Configure SMTP

Set variables in the service environment, restart, and verify with a controlled staging action.

```dotenv
EMAIL_ENABLED=true
SMTP_HOST=smtp.example.org
SMTP_PORT=465
SMTP_SECURE=true
SMTP_FROM=cluster@example.org
SMTP_TO=operators@example.org
```

For authenticated delivery also supply `SMTP_USER` and `SMTP_PASS` privately. `SMTP_SECURE=true` requests TLS on connect. For a relay using STARTTLS, choose its submission port and set `SMTP_SECURE=false`. Trust the relay CA and keep certificate verification enabled. Use comma-separated recipients. The server refuses to start when email is enabled without `SMTP_TO`.

## Webhooks and custom policy

`WEBHOOK_ENABLED=true` and a comma-separated `WEBHOOK_URLS` configure the transport. The server refuses to start when webhooks are enabled without a URL. The default notification types still select email. To deliver a webhook, add `NOTIFICATION_CHANNELS.WEBHOOK` to the intended type and any matching action override in [notificationConfig.js](../src/server/utils/notificationConfig.js). The [adapter](../src/server/utils/notificationService.js) maps actions, status changes and alerts. Review the [payload](../src/server/utils/webhookNotifier.js) before enabling an external receiver. Hostnames, users, timestamps and reasons may be sensitive. Use a controlled HTTPS endpoint. Check receiver logs for duplicates if delivery was retried.

## Validate and troubleshoot

1. Using a [session](API-REFERENCE.md#login-and-probes), read `GET /api/health/notifications`. Check both the channel flags and counters. A flag alone does not verify delivery.
2. Perform an authorized staging close and reopen. Confirm actual receipt, action result and ordering. Check that repeating a scan without a state change does not generate another availability transition.
3. Compare `LOG_DIR/manage.log` for actions, `detailed.log` for errors and `notification-history.json` for recent attempts. The service retains a bounded history of up to 1,000 entries. Protect all three files and rotate logs separately.
4. For missing mail, verify the action's routing and channel, SMTP recipient, network, authentication, CA chain and relay policy. For missing webhooks check the action override and receiver status. A successful host action can coexist with failed delivery.

The retry policy and channel settings are in `notificationConfig.js`. Do not use notifications as the source of truth for current host state.
