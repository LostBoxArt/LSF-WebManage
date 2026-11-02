# Notification System

## Overview

LSF-WebManage uses a unified notification system for host-management events. Production host action notifications are delivered by email only.

**Location**: `src/server/utils/`
- `notificationService.js` - Core notification management
- `notificationConfig.js` - Configuration management  
- `notificationConstants.js` - Shared constants
- `notificationChannels.js` - Channel implementations
- `notificationTemplates.js` - Message templates
- `webhookNotifier.js` - Webhook delivery

---

## Key Features

### Intelligent Routing
- **Priority-based delivery**: Four-level priority system routes notifications to appropriate channels
- **Type-based routing**: Different notification types use different channel combinations
- **Action-specific overrides**: Critical actions can override default routing rules

### Batching & Deduplication
- **Automatic batching**: Similar notifications grouped within time windows
- **Reduced noise**: Prevents notification fatigue from repetitive events
- **Configurable windows**: Different batch windows per priority level

### Delivery Channel
- **Email**: Production notification channel for host actions, monitoring completions, status changes, and alerts
- **Webhook/Console notification channels**: Disabled in the production notification routing

### Reliability
- **Retry logic**: Exponential backoff for failed deliveries
- **Persistent history**: Searchable notification archive
- **Error recovery**: Graceful degradation when channels fail

---

## Architecture

```
Notification Event
    ↓
NotificationService
    ↓
Priority & Type Determination
    ↓
Email Delivery
    ↓
History Storage
```

---

## Priority System

### Priority Levels

```javascript
NOTIFICATION_PRIORITIES = {
  LOW: 1,
  NORMAL: 2,
  HIGH: 3,
  CRITICAL: 4
}
```

### Priority Routing

All priorities route to email in production. Notification batching is disabled so host action emails are delivered immediately.

---

## Notification Types

### ACTION
**Purpose**: System actions performed by users

**Default Priority**: NORMAL  
**Channels**: Email
**Batching**: Disabled

**Examples**:
- `open_hosts` - Hosts opened for job scheduling
- `close_hosts` - Hosts closed for maintenance
- `monitor_host` - Monitoring initiated
- `start_gpfs` - GPFS services started

### STATUS_CHANGE
**Purpose**: Host availability state changes

**Default Priority**: HIGH  
**Channels**: Email
**Batching**: Disabled (immediate)

**Examples**:
- Host became unavailable
- Host became available again

### ALERT
**Purpose**: Critical system alerts

**Default Priority**: CRITICAL  
**Channels**: Email
**Batching**: Disabled (immediate)

**Examples**:
- System failures
- Security violations
- Resource exhaustion

### INFO
**Purpose**: Informational messages

**Default Priority**: LOW
**Channels**: Disabled
**Batching**: Disabled

**Examples**:
- System startup
- Configuration changes
- Routine status updates

### ERROR
**Purpose**: Error conditions

**Default Priority**: HIGH  
**Channels**: Email
**Batching**: Disabled (immediate)

**Examples**:
- Command execution failures
- API errors
- Integration failures

---

## Notification Channels

### Webhook Integration

**Purpose**: Send notifications to external monitoring systems

#### Configuration
```javascript
// In server.config.js
webhook: {
  enabled: false,  // Disabled by default
  urls: [
    'http://webhook.example.com:8080/api/errors',
    'https://external-system.com/webhooks/lsf-webmanage'
  ],
  timeout: 5000,
  retries: 2,
  headers: {
    'Content-Type': 'application/json',
    'User-Agent': 'LSF-WebManage-Error-Reporter/1.0',
    'X-Custom-Header': 'optional-value'
  }
}
```

#### Payload Format
```json
{
  "timestamp": "2026-01-15T14:30:00.000Z",
  "server": "lsf-webmanage",
  "type": "error",
  "priority": "HIGH",
  "notification": {
    "action": "close_hosts",
    "host": "node800",
    "user": "admin",
    "message": "Host closed for maintenance",
    "details": "Scheduled maintenance window"
  }
}
```

#### Delivery Behavior
- **Parallel Delivery**: All configured URLs receive notifications simultaneously
- **Timeout**: 5 seconds per request
- **Retries**: 2 retry attempts with exponential backoff
- **Failure Handling**: Logs errors but doesn't block other channels

### Email Notifications

**Primary production notification channel.**

#### Configuration
```javascript
// In server.config.js
email: {
  enabled: true,
  host: 'smtp.example.com',
  port: 25,
  from: 'manage@example.com',
  to: 'admin@example.com'
}
```

#### Message Format
- Plain text email notifications
- Subject: `[Host Management] {Action} - {Host}`
- Body: action, timestamp, user, host list, and status

### Console Logging

Console notification delivery is disabled. Action and diagnostic logs are still written to the configured log files for audit/debugging.

#### Features
- Timestamps on all messages
- Color-coded by priority (if terminal supports)
- Structured log format
- Never batched (immediate)

#### Log Levels
- **CRITICAL**: Red text, `[CRITICAL]` prefix
- **HIGH**: Yellow text, `[HIGH]` prefix
- **NORMAL**: Default color, `[INFO]` prefix
- **LOW**: Gray text, `[DEBUG]` prefix

---

## Batching System

### Purpose
Reduce notification noise by grouping similar notifications within time windows.

### Configuration

```javascript
global: {
  batching: {
    enabled: true,
    delay: 1000,        // 1 second collection window
    maxBatchSize: 10    // Max notifications per batch
  }
}
```

### Batch Windows by Priority

| Priority | Batch Window | Max Batch Size | Behavior |
|----------|--------------|----------------|----------|
| CRITICAL | 0ms (disabled) | N/A | Immediate delivery |
| HIGH | 30 seconds | 5 | Quick grouping |
| NORMAL | 5 minutes | 10 | Standard batching |
| LOW | 15 minutes | 20 | Heavy batching |

### Batching Logic

1. **Notification Arrives**: Added to priority-specific queue
2. **Timer Starts**: If first in queue, starts batch window timer
3. **Collection**: Similar notifications collected during window
4. **Delivery**: At window end, batch delivered to channels
5. **Reset**: Queue cleared, ready for next batch

**Example Batched Notification**:
```
🔓 Multiple Hosts Opened (3 actions)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Time: Oct 23, 2025, 2:30 PM - 2:32 PM

1. node800 opened by admin
2. node801 opened by admin  
3. node802 opened by jdoe

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

### Disabling Batching

For specific notification types or actions:
```javascript
notificationTypes: {
  STATUS_CHANGE: {
    batching: false  // Always send immediately
  }
}
```

---

## Retry Logic

### Exponential Backoff

Failed notification deliveries are retried with increasing delays:

```javascript
retry: {
  enabled: true,
  maxAttempts: 3,
  baseDelay: 1000,    // 1 second
  maxDelay: 30000     // 30 seconds max
}
```

**Retry Schedule**:
1. Attempt 1: Immediate
2. Attempt 2: After 1 second
3. Attempt 3: After 2 seconds (2^1 × baseDelay)
4. Attempt 4: After 4 seconds (2^2 × baseDelay)

**Max Delay**: Capped at 30 seconds regardless of calculation

### Per-Channel Retry

Different channels can have different retry settings:

```javascript
channels: {
  webhook: {
    retry: true,
    retries: 2  // Fewer retries for webhooks
  },
  email: {
    retry: false  // No retries for email
  }
}
```

### Failure Handling

**All Retries Exhausted**:
- Error logged to console
- Notification marked as failed in history
- Other channels continue normally
- System operation not affected

---

## Notification History

### Purpose
Maintain searchable archive of all notifications for audit and analysis.

### Storage

**Location**: In-memory Map with optional file persistence  
**Max Entries**: 1000 (oldest removed first)  
**Persistence**: Configurable (currently in-memory only)

### History Entry Format
```javascript
{
  id: "notif_1698765432_abc123",
  timestamp: "2026-01-15T14:30:00.000Z",
  type: "ACTION",
  priority: "NORMAL",
  channels: ["email", "console"],
  data: {
    action: "open_hosts",
    host: "node800",
    user: "admin",
    message: "Host opened successfully"
  },
  delivery: {
    email: { success: true, attempts: 1 },
    console: { success: true, attempts: 1 }
  }
}
```

### Accessing History

Currently internal only - future enhancement will expose via API endpoint.

---

## Action-Specific Overrides

### Purpose
Override default notification behavior for specific critical actions.

### Configuration

```javascript
actionOverrides: {
  'monitor_complete': {
    priority: NOTIFICATION_PRIORITIES.HIGH,
    channels: [NOTIFICATION_CHANNELS.EMAIL, NOTIFICATION_CHANNELS.CONSOLE],
    batching: false
  },
  'host_unavailable': {
    priority: NOTIFICATION_PRIORITIES.CRITICAL,
    channels: [NOTIFICATION_CHANNELS.EMAIL, NOTIFICATION_CHANNELS.CONSOLE],
    batching: false
  },
  'ERROR': {
    priority: NOTIFICATION_PRIORITIES.HIGH,
    channels: [NOTIFICATION_CHANNELS.EMAIL, NOTIFICATION_CHANNELS.WEBHOOK, NOTIFICATION_CHANNELS.CONSOLE],
    batching: false
  }
}
```

### Precedence

1. **Action-specific override** (highest)
2. Notification type default
3. Global default (lowest)

---

## Usage Examples

### Sending Notifications

#### From Code (JavaScript)
```javascript
import notificationService from './notificationService.js';
import { NOTIFICATION_TYPES, NOTIFICATION_PRIORITIES } from './notificationConstants.js';

// Simple notification
notificationService.sendNotification(
  NOTIFICATION_TYPES.INFO,
  {
    message: 'System maintenance scheduled',
    details: 'Tomorrow at 2 AM'
  },
  NOTIFICATION_PRIORITIES.LOW
);

// Action notification
notificationService.sendNotification(
  NOTIFICATION_TYPES.ACTION,
  {
    action: 'open_hosts',
    host: ['node800', 'node801'],
    user: 'admin',
    result: 'SUCCESS - Hosts opened',
    timestamp: new Date()
  },
  NOTIFICATION_PRIORITIES.NORMAL
);

// Status change notification
notificationService.sendNotification(
  NOTIFICATION_TYPES.STATUS_CHANGE,
  {
    changeType: 'unavailable',
    hosts: ['node900'],
    timestamp: new Date()
  },
  NOTIFICATION_PRIORITIES.HIGH
);

// Error notification
notificationService.sendNotification(
  NOTIFICATION_TYPES.ERROR,
  {
    message: 'Failed to execute command',
    details: 'Connection timeout',
    error: errorObject
  },
  NOTIFICATION_PRIORITIES.HIGH
);
```

### Automatic Notifications

Many system events trigger notifications automatically:



**Monitoring Events** (`hostMonitoringManager.js`):
```javascript
notificationService.sendNotification(
  NOTIFICATION_TYPES.INFO,
  {
    message: `Started monitoring session for host ${host}`,
    details: `User: ${user}, Reason: ${reason}, Reboot: ${shouldReboot}`
  },
  NOTIFICATION_PRIORITIES.LOW
);
```

**Availability Monitoring** (`hostMonitor.js`):
```javascript
notificationService.sendNotification(
  NOTIFICATION_TYPES.STATUS_CHANGE,
  {
    changeType: 'unavailable',
    hosts: unavailableHosts,
    timestamp: new Date()
  },
  NOTIFICATION_PRIORITIES.HIGH
);
```

---

## Configuration Management

### Runtime Configuration

```javascript
import notificationConfig from './notificationConfig.js';

// Check if channel is enabled
if (notificationConfig.isChannelEnabled('email')) {
  // Send by email
}

// Get channels for notification type
const channels = notificationConfig.getChannelsForNotificationType('ACTION');

// Get priority for action
const priority = notificationConfig.getNotificationPriority('ACTION', 'open_hosts');

// Check if action should notify
if (notificationConfig.shouldNotifyForAction('check_host')) {
  // Send notification
}
```

### Updating Configuration

```javascript
notificationConfig.updateConfig({
  channels: {
    email: {
      enabled: false  // Disable email temporarily
    }
  }
});
```

### Exporting/Resetting

```javascript
// Export current config
const config = notificationConfig.exportConfig();

// Reset to defaults
notificationConfig.resetToDefaults();
```

---

## Best Practices

### For Developers

1. **Use Appropriate Types**: Choose the correct notification type for the event
2. **Set Priorities Wisely**: Don't overuse CRITICAL priority
3. **Include Context**: Provide enough detail for actionable notifications
4. **Test Channels**: Verify notifications work before deploying
5. **Handle Failures**: Don't let notification failures break core functionality

### For System Administrators

1. **Configure Channels**: Enable only needed channels to reduce noise
2. **Tune Batching**: Adjust batch windows based on notification volume
3. **Monitor Delivery**: Check email/webhook endpoints are reachable
4. **Review History**: Periodically review notification patterns
5. **Update Tokens**: Rotate webhook tokens and API keys regularly

### For Operations Teams

1. **Watch for Patterns**: Repeated notifications may indicate issues
2. **Acknowledge Alerts**: Critical notifications require response
3. **Escalate Failures**: Report channel delivery failures
4. **Provide Feedback**: Suggest notification improvements

---

## Troubleshooting

### Webhook Not Receiving Notifications

**Check**:
1. `config.webhook.enabled = true`
2. URLs are correct and reachable
3. Firewall allows outbound connections
4. Webhook endpoint responds within timeout (5s)
5. Server logs for webhook errors

**Test**:
```bash
# Test webhook endpoint
curl -X POST your-webhook-url \
  -H "Content-Type: application/json" \
  -d '{"test":"message"}'
```

### Notification Spam

**Solutions**:
1. Increase batch windows for NORMAL priority
2. Add actions to `excludeActions` list
3. Reduce monitoring check frequency
4. Enable batching for action types

### Missing Critical Notifications

**Check**:
1. Priority is set to CRITICAL
2. Batching is disabled for the type
3. All required channels are enabled
4. No rate limiting configured

---

## Future Enhancements

### Planned Features
- Web UI for notification history browsing
- Custom notification templates per channel
- User-specific notification preferences
- Notification suppression windows (maintenance mode)
- Advanced filtering and routing rules

### Under Consideration
- SMS/phone call integration for critical alerts
- Microsoft Teams integration
- PagerDuty integration
- Notification analytics dashboard
- A/B testing for notification effectiveness

---

**Last Updated**: February 2026  
**Configuration File**: `src/server/config/server.config.js`  
**Primary Channel**: Email (`admin@example.com`)
