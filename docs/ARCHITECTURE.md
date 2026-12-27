# System architecture

One Node process serves the Vite build and the Express API. The React client and terminal client share command validation, scheduling and audit data. There is no worker queue or separate database server. Each process owns its timers and in-memory caches. Run one instance per installation.

```mermaid
flowchart LR
  Browser -->|HTTPS| Proxy
  CLI -->|HTTPS| Proxy
  Proxy --> Express
  Express --> Auth
  Auth --> SQLite
  Auth --> NSS[NSS and PAM]
  Express --> Commands
  Commands --> LSF
  Commands --> GPFS
  Commands --> SSH[GPU hosts]
  Express --> Maintenance
  Maintenance --> LSF
  Maintenance -->|Launch and poll workflow| Tower
  Tower -->|Informational callback| Express
  Zabbix -->|Key| Express
  Express --> Reports
  Reports --> Collectors[Python collectors]
  Collectors --> Managers[Vendor managers]
  Express --> Context[Inventory and Grafana]
  Maintenance --> Notifications
  Notifications --> SMTP
```

## Request boundaries

- [index.js](../src/server/index.js) binds the service and starts availability, usage and optional hardware/power loops. [app.js](../src/server/app.js) initializes sessions, security headers, origin checks, JSON parsing, static assets and route mounts.
- Browser login checks environment-backed bcrypt accounts first. A configured local name cannot fall through to system login after a wrong password. System users need exact group membership and a successful password check through `su`. Root execution disables that path. Sessions use a rolling HttpOnly, SameSite=Lax cookie and a local SQLite store. Production startup fails if session storage cannot initialize.
- Trusted terminal calls carry a request-scoped identity. The token is equivalent to a local administrator and does not create an authenticated browser session. Zabbix keys authorize only the integration and power routes. Tower's callback uses its own header. See [security](../SECURITY.md).
- [Routes](../src/server/api/routes) validate requests. [Command service](../src/server/services/command.service.js) dispatches explicit host actions and supported compatibility strings. [LSF utilities](../src/server/utils/lsfCommands.js) build scheduler commands. [Shell helper](../src/server/utils/shell.js) is an internal command runner. Never pass arbitrary request text to it.

## Frontend

[App](../src/App.tsx) handles the authenticated shell. [OperationsConsole](../src/components/operations/OperationsConsole.tsx) coordinates navigation, selection and confirmations. [Shared data](../src/hooks/useOperationsConsoleData.ts) loads independent sources, derives host rows and tracks refresh failures. [API helpers](../src/lib/api.ts) handle HTTP responses. [Operations types](../src/types/operations.ts) describe the UI contract. Keep selected hosts separate from focused details. Missing optional data must not authorize or block a host operation.

The client periodically fetches state. The logs endpoint also offers server-sent events. [Terminal execution](../TUI/src/executor.js) maps commands to structured payloads or specific REST routes. The CLI can exit independently of a maintenance session.

## State and recovery

| Location | Contents and lifecycle |
| --- | --- |
| `SESSION_DB_DIR/SESSION_DB_NAME` | SQLite sessions. Keep local and writable. |
| `DATA_DIR/monitoring-state.json` | Active drains, Tower identifiers and pending reopen times. Loaded at startup. |
| `DATA_DIR/monitoring-history.json` | Bounded history of terminal session outcomes. |
| `DATA_DIR/availability-state.json` | Previous unavailable set used for change detection. |
| `DATA_DIR/zabbix-keys.json` | Hashed keys and revocation metadata. |
| `DATA_DIR/reports` | User samples, lab cache and generated aggregates. |
| `DATA_DIR/host-usage` | Host snapshots and archives. |
| `LOG_DIR` | Action log, detailed diagnostics and notification history. |
| `HW_STATE_REPORT_DIR` and `POWER_REPORT_DIR` | JSON hardware snapshots and CSV measurements from separate Python processes. |

The maintenance manager checks the current session after each lookup. It requires one matching `closed_Adm` host with `RUN = 0` before completing a drain or launching a reboot. It persists transitions and polls the workflow ID returned at launch. Even after restart, a pending reopen needs a fresh success result from the controller. Collector refreshes share in-flight work per scope. Inventory and Grafana use short-lived in-memory caches. Filesystem state and controller actions are separate operations. After a crash check the external job before retrying. See [upgrade and recovery](INSTALLATION.md#upgrade-and-rollback).

## Extension points

When adding an action, define its input and authorization in a route, implement typed or validated service arguments, preserve per-target outcomes and test denied requests and partial failures. Add the web review step and CLI mapping where applicable. Update the [HTTP reference](API-REFERENCE.md), [configuration template](../.env.example) and [staging checklist](STAGING-CHECKLIST.md).
