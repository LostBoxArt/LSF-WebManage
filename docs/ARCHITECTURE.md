# LSF-WebManage Architecture

## System Overview

LSF-WebManage uses a modern full-stack architecture with React + TypeScript on the frontend and Node.js + Express on the backend. The system is designed with a unified backend that serves both web and terminal interfaces, ensuring consistency and reducing code duplication.

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                     Client Layer                             │
├───────────────────────────┬─────────────────────────────────┤
│   Web UI (React/TS)       │    TUI (Node.js CLI)            │
│   - Vite Build System     │    - Interactive Mode           │
│   - Tailwind CSS          │    - Command-Line Mode          │
│   - Server-Sent Events    │    - Batch Operations           │
└─────────────┬─────────────┴──────────────┬──────────────────┘
              │                            │
              │   ┌────────────────────────┘
              │   │
              ▼   ▼
┌─────────────────────────────────────────────────────────────┐
│                    Unified API Layer                         │
│  ┌─────────────────────────────────────────────────────────┐│
│  │ Authentication Middleware (Session + API Key)           ││
│  └──────────────────────────────┬──────────────────────────┘│
│  ┌──────────────────────────────▼──────────────────────────┐│
│  │ API Routes                                              ││
│  │  /api/auth/* | /api/execute | /api/*          ││
│  │  /api/logs/* | /api/reports/* | /api/zabbix/*          ││
│  └──────────────────────────────┬──────────────────────────┘│
└───────────────────────────────┬─┴───────────────────────────┘
                                │
              ┌─────────────────┼─────────────────┐
              │                 │                 │
              ▼                 ▼                 ▼
┌──────────────────┐  ┌─────────────────┐  ┌────────────────┐
│ Command Service  │  │ Notification    │  │ Auth Service   │
│ - LSF Commands   │  │ Service         │  │ - LDAP         │
│ - GPU Checks     │  │ - Console       │  │ - Local Admin  │
│ - GPFS Ops       │  │ - Webhooks      │  │ - Sessions     │
└────────┬─────────┘  │ - Email         │  └────────────────┘
         │            └─────────────────┘
         ▼
┌─────────────────────────────────────────────────────────────┐
│              Infrastructure Integration                      │
│  ┌────────────┐  ┌───────────┐  ┌──────────┐  ┌──────────┐│
│  │ LSF        │  │ Tower     │  │ Zabbix   │  │ Email    ││
│  │ (bhosts,   │  │ (Ansible  │  │ (Monitor)│  │ (Notify) ││
│  │  bjobs)    │  │  Reboot)  │  │          │  │          ││
│  └────────────┘  └───────────┘  └──────────┘  └──────────┘│
└─────────────────────────────────────────────────────────────┘
```

## Technology Stack

### Frontend
- **Framework**: React 18.3 with TypeScript 5.8
- **Build Tool**: Vite 6.4
- **Styling**: Tailwind CSS 3.4 with custom enterprise theme
- **State Management**: React Hooks (useState, useEffect, useCallback, useRef)
- **HTTP Client**: Axios 1.20 with custom API wrapper
- **UI Libraries**: 
  - Radix UI (Dialog, Select components)
  - Lucide React (Icons)
  - react-hot-toast (Notifications)
  - cmdk (Command menu)

### Backend
- **Runtime**: Node.js 20+ (required by nodemailer 10; production runs Node 23)
- **Framework**: Express.js 4.22
- **Authentication**: 
  - express-session 1.19 (session management)
  - bcrypt 6.0 (password hashing for local admin)
- **Notifications**: 
  - nodemailer 10.2 (email fallback)
  - axios (webhook support)

### Development Tools
- **Linting**: ESLint 8.57 with TypeScript support
- **CSS Processing**: PostCSS 8.5 with autoprefixer, import, and nesting plugins
- **Type Checking**: TypeScript with strict mode

## Frontend Architecture

### Component Hierarchy

```
App (src/App.tsx)
└── ErrorBoundary
    ├── LoginForm (unauthenticated)
    └── OperationsConsole (operations shell)
        └── OperationsConsole (authenticated)
            ├── Header
            ├── CommandMenu
            ├── OverviewSection
            ├── Hosts workspace
            │   ├── host table
            │   ├── host action panel
            │   └── host detail panel
            ├── MonitoringSection
            ├── GpfsSection
            ├── ReportsSection
            │   └── Reports (embedded analytics UI)
            └── Shared shell primitives
                ├── MetricCard
                ├── Panel
                ├── EmptyState
                ├── confirmation dialog
                └── command output panel
```

### Key Components

#### OperationsConsole
**Location**: `src/components/operations/OperationsConsole.tsx`

Compatibility export for the authenticated shell. It currently re-exports `OperationsConsole` so older imports continue to work.

#### OperationsConsole
**Location**: `src/components/operations/OperationsConsole.tsx`

Root-level authenticated workspace providing:
- Desktop-first shell with persistent left navigation and top bar
- Section routing for `Overview`, `Hosts`, `Monitoring`, `GPFS`, and `Reports`
- Shared command execution, confirmation, and operator-visible output state
- Host-centric workflow model with contextual row actions and bulk review
- Sortable data tables and section-level metric cards

**Props**:
```typescript
interface ManageInterfaceProps {
  username: string;
  onLogout: () => void;
}
```

### Authenticated UI Sections

#### OverviewSection
- High-signal cluster summary cards
- Click-through host summary cards for `Closed`, `Busy`, `Full`, `Unavailable`, and `Free`
- Priority issues table
- Read-only infrastructure summary block backed by Grafana
- Queue pressure summary
- Recent actions and non-host signals

#### Hosts Workspace
- Search, preset filters, selection state, and sortable host table (`Host`, `Status`, `Jobs`, `Util`, `Monitoring`, and `Reason`)
- Selection-first host action panel
- Host detail panel with reason, executor, jobs, recent activity, and optional Inventory asset context
- Inline row actions and selected-host quick actions

#### MonitoringSection
- Active session table with stop controls
- Recent session timeline
- Availability monitor status

#### GpfsSection
- Cluster-level health summary first
- Sortable node/status/reason table
- Action studio for `show_health`, `resolve_event`, and `start_gpfs`
- Confirmation-first state-changing flow

#### ReportsSection
- Report freshness and storage metrics
- Embedded report generation/download UI

#### Legacy Feature Components

The old menu-driven feature components remain in the repository but are no longer the primary authenticated surface:
- `CheckHost`
- `ManageHosts`
- `MonitorHost`
- `ManageGPFS`
- `Jobs`
- `Reports`

Their main current roles are:
- preserving compatibility during the redesign transition
- keeping shared logic available where still embedded
- reducing migration risk while the replacement is validated

### Custom Hooks

#### useCommandExecution
**Location**: `src/hooks/useCommandExecution.ts`

Manages command execution state and API calls:
```typescript
interface CommandExecutionState {
  output: string;
  isLoading: boolean;
  error: string | null;
}

const { execute, clearOutput, output, isLoading, error } = useCommandExecution();
```

**Features**:
- User-initiated command guard (`window.userInitiatedCommand`)
- Loading state with 30-second safety timeout
- Session expiration detection and automatic logout
- Support for both string commands and structured payloads
- Toast notifications for errors
- Latest operator-visible output panel for command feedback inside the authenticated shell

#### useOperationsConsoleData
**Location**: `src/hooks/useOperationsConsoleData.ts`

Aggregates the data needed by the redesigned shell:
```typescript
interface OperationsConsoleState {
  hosts: HostStatusRecord[];
  closedHosts: ClosedHostsResponse['hosts'];
  monitoring: MonitoringOverview | null;
  queues: QueueStatusRecord[];
  history: LogEntry[];
  reportsInfo: ReportsInfoResponse | null;
  hostRows: HostRowViewModel[];
  gpfsHealth: GpfsHealthSummary | null;
  refreshData: (options?: { silent?: boolean }) => Promise<void>;
  refreshGpfs: (options?: { silent?: boolean; nodes?: string }) => Promise<GpfsHealthSummary | null>;
}
```

**Responsibilities**:
- fan-out loading of host, monitoring, queue, log, and report metadata
- no-overlap refresh protection
- separate GPFS refresh lifecycle
- transformation of raw API data into host row view models

#### Inventory Integration Path

- `OperationsConsole` requests `/api/inventory-context/:hostname` only for the selected host
- Express route proxies server-to-server to Inventory `GET /api/integration/hosts`
- Inventory data is additive only: it enriches Host Detail and provides direct links to Inventory and physical-host BMCs
- Operational truth remains in LSF-WebManage (`open/close/monitor/requeue/GPFS` do not depend on Inventory)

#### HW State Path

- `HwStateSection` (`src/components/operations/HwStateSection.tsx`) fetches `/api/hw-state` lazily via `useHwStateData`, only while the tab is active
- `hwStateScheduler` runs `scripts/hw_state_report.py` every 15 minutes; the collector polls HPE OneView, Dell OpenManage Enterprise and Lenovo XClarity and writes a JSON snapshot
- `hwStateStore` serves the newest snapshot behind a per-directory TTL cache and enriches it with live LSF status
- Hardware data is additive only and read-only: no HW State path issues a write to a vendor appliance, and a vendor, snapshot or LSF failure degrades the payload rather than failing the request
- Cluster membership comes from LSF, so hosts missing from every vendor manager surface as `unmanaged`
- See `docs/HW-STATE.md`

#### useAutoRefresh
**Location**: `src/hooks/useAutoRefresh.ts`

Manages automatic refresh intervals with safety guarantees:
```typescript
interface UseAutoRefreshProps {
  enabled: boolean;
  interval?: number;          // default: 90000ms (90 seconds)
  onRefresh: () => Promise<void>;
  isExecuting?: boolean;
  hasInitialCheck?: boolean;  // requires manual check before enabling
}

const { isActive, clearInterval } = useAutoRefresh({ ... });
```

**Safety Features**:
- Requires initial manual check before enabling
- Enforces a minimum 30-second interval
- Prevents overlapping refreshes by scheduling the next run only after the current refresh completes
- Automatic cleanup on unmount
- Stops the loop after refresh failures instead of continuing in an unknown state

### State Management Patterns

1. **Component-Local State**: Section state, selection state, dialogs, sorts, filters, and form state
2. **Session Context**: Username and authentication status via `req.session`
3. **Toast Context**: Global toast notifications via `ToastContext`
4. **Command Output State**: Shared operator-visible feedback for state-changing actions
5. **Server-Sent Events**: Real-time log streaming via `/api/logs/stream`

### Data Flow

```
User Action
    ↓
Component Event Handler
    ↓
useCommandExecution.execute(command, username)
    ↓
API Call (POST /api/execute)
    ↓
Backend Command Service
    ↓
Shell Command / LSF / GPFS
    ↓
Response Processing
    ↓
State Update
    ↓
Component Re-render
```

## Backend Architecture

### Directory Structure

```
src/server/
├── api/
│   └── routes/           # Express route handlers
│       ├── auth.js       # Authentication endpoints
│       ├── commands.js   # Command execution
│       ├── logs.js       # Log streaming & history
│       ├── reports.js    # Usage reports
│       ├── health.js     # Health checks
│       ├── tower.js      # Tower callbacks
│       └── zabbix.js     # Zabbix integration
├── services/             # Business logic layer
│   ├── auth.service.js   # LDAP & local admin auth
│   ├── command.service.js # Command execution logic
│   └── log.service.js    # Log management
├── middleware/           # Express middleware
│   ├── auth.middleware.js    # Session validation
│   ├── apiKey.middleware.js  # API key validation
│   ├── security.middleware.js # Security headers
│   └── error.middleware.js   # Error handling
├── utils/                # Helper utilities
│   ├── shell.js          # Shell command execution
│   ├── logger.js         # Action logging
│   ├── hostMonitor.js    # Background availability monitoring
│   ├── hostMonitoringManager.js  # Maintenance monitoring
│   ├── notificationService.js    # Unified notifications
│   ├── notificationChannels.js   # Channel implementations
│   ├── webhookNotifier.js # Webhook delivery
│   └── [usage reports, storage, caching]
└── config/               # Configuration
    ├── server.config.js  # Server settings
    └── security.config.js # Security policies
```

### Service Layer

#### AuthService
**Location**: `src/server/services/auth.service.js`

**Methods**:
- `verifyLocalAdmin(username, password)` - Check against configured local admin
- `verifyLdap(username, password)` - LDAP authentication with group check
- `createSession(req, username, isLocalAdmin)` - Initialize session
- `destroySession(req)` - End session
- `isAuthenticated(req)` - Check session validity
- `getCurrentUser(req)` - Get user info from session

**LDAP Authentication Flow**:
1. Verify user exists via `getent passwd <username>`
2. Check group membership: `id -Gn <username>` must list the configured `ADMIN_GROUP`
3. Validate password: `echo "<password>" | su <username> -c "exit"`
4. Create httpOnly session cookie on success

#### CommandService
**Location**: `src/server/services/command.service.js`

**Key Methods**:
- `executeCommand(commandOrPayload, userName)` - Unified command execution
- `checkGpuStatus()` - Parallel SSH GPU queries
- `checkHostsStatus()` - Host utilization data
- Handles both structured commands and legacy string commands
- Uses validated/quoted LSF wrappers for host state changes

#### Command Safety Helpers
**Location**: `src/server/utils/commandSafety.js`

Shared shell-safety helpers:
- Validates hostnames and usernames against strict allow-lists
- Quotes shell arguments before they are passed to `exec`
- Used by shell command mappings, LSF admin wrappers, and LDAP pre-checks

#### Host Data Helpers
**Location**: `src/server/utils/hostData.js`

Shared route/data helpers:
- Parse `check_closed_hosts` output into structured API objects
- Preserve exact host matching when route-level filtering is needed
- Prevent false positives such as `node500` matching `node5001`

For host-specific RUN-job lookups, the primary path now uses LSF host filtering (`bjobs -m <hostname>`) in `src/server/utils/lsfCommands.js` instead of relying on app-side `EXEC_HOST` parsing.

**Structured Commands**:
```javascript
// OPEN_HOSTS_STRUCTURED
{
  actionType: 'OPEN_HOSTS_STRUCTURED',
  payload: {
    hosts: ['node800', 'node801'],
    username: 'admin'
  }
}

// CLOSE_HOSTS_STRUCTURED
{
  actionType: 'CLOSE_HOSTS_STRUCTURED',
  payload: {
    hosts: ['node800'],
    username: 'admin',
    reason: 'Maintenance'
  }
}

// MONITOR_HOST_STRUCTURED
{
  actionType: 'MONITOR_HOST_STRUCTURED',
  payload: {
    hosts: ['node800'],
    username: 'admin',
    reason: 'GPU testing',
    reboot: true
  }
}
```

**Legacy String Commands**:
- `monitor_host <host> "<user>" "<reason>" [--reboot]`
- `check_closed_hosts [--sort {name|jobs}]`
- `check_unavailable_hosts`
- `check_host_status <hostname>`
- `manage_gpfs <action> <nodes>`

**Tower Integration**:
- Triggers Ansible Tower workflow for automated reboots
- Waits for Tower callback before reopening host
- 15-minute callback timeout with fallback notifications
- Configured LSF initialization delay before reopen (default: 6 minutes)

### Monitoring Systems

#### Host Availability Monitoring
**Location**: `src/server/utils/hostMonitor.js`

Background service for cluster-wide health monitoring:
- Configurable check interval (default: 5 minutes)
- Detects hosts becoming unavailable/available
- Sends notifications on state changes
- Control via `/api/host-monitoring/*` endpoints

#### Host Maintenance Monitoring
**Location**: `src/server/utils/hostMonitoringManager.js`

Per-host monitoring for maintenance operations:

**Features**:
- Monitors **running jobs only** (RUN column from `bhosts -w`)
- 60-second check interval
- 2-week timeout (configurable via `MONITORING_TIMEOUT_MS`, default 14 days)
- State persistence across server restarts
- Optional Tower-based automated reboot
- Force restart capability for stuck sessions

**State Files**:
- `data/monitoring-state.json` - Active sessions
- `data/monitoring-history.json` - Completed sessions

**Monitoring Flow**:
```
1. Close host(s)
2. Start 60-second interval check
3. Parse RUN column (index 5 from bhosts -w output)
4. When RUN reaches 0:
   - With --reboot: Trigger Tower → Wait for callback → Auto-reopen
   - Without: Send completion notification → Keep closed
5. Cleanup monitoring session
```

**Constants**:
```javascript
MONITORING_TIMEOUT = 14 * 24 * 60 * 60 * 1000;  // 2 weeks
MONITORING_CHECK_INTERVAL = 60000;              // 60 seconds
MAX_MONITORING_SESSIONS = 100;
```

### Notification System

#### NotificationService
**Location**: `src/server/utils/notificationService.js`

Unified notification management with intelligent routing:

**Features**:
- Multi-channel support (webhook, email, console)
- Priority-based routing (CRITICAL, HIGH, MEDIUM, LOW)
- Automatic batching of similar notifications
- Persistent notification history
- Exponential backoff retry logic

**Priority Levels**:
```javascript
CRITICAL: {
  channels: ['webhook', 'email', 'console'],
  batchWindow: 0  // No batching for critical
}
HIGH: {
  channels: ['webhook', 'console'],
  batchWindow: 30000  // 30 seconds
}
MEDIUM: {
  channels: ['email', 'console'],
  batchWindow: 300000  // 5 minutes
}
LOW: {
  channels: ['console'],
  batchWindow: 900000  // 15 minutes
}
```

#### Channel Implementations

**Webhooks** (`src/server/utils/webhookNotifier.js`):
- POST to configured external URLs
- Timeout and retry handling
- Standard JSON payload format

**Email** (via `nodemailer`):
- Primary production channel
- Configured SMTP: `smtp.example.com:25`
- Enabled by default (`EMAIL_ENABLED`)

### Database & Storage

No traditional database used. Data storage via:

**JSON Files**:
- `data/monitoring-state.json` - Active monitoring sessions
- `data/monitoring-history.json` - Completed monitoring sessions
- `/var/log/lsf-webmanage/reports/snapshots/*.json` - Usage snapshots
- `/var/log/lsf-webmanage/reports/weekly/*.json` - Weekly reports
- `/var/log/lsf-webmanage/reports/monthly/*.json` - Monthly reports

**Log Files**:
- `/var/log/lsf-webmanage/manage.log` - Main application log
- `/var/log/lsf-webmanage/error.log` - Error-specific log

### External Integrations

#### IBM Spectrum LSF
Commands executed via shell:
- `bhosts -w [hostname]` - Host status and job counts
- `bjobs -u all -w` - All jobs queue
- `badmin hopen <hostname>` - Open host
- `badmin hclose -C "<reason>" <hostname>` - Close host

#### Ansible Tower
**Configuration**: `config.tower` in `server.config.js`
- Workflow Template ID: 14
- Callback URL: `http://localhost:3001/api/health/tower/callback`
- Triggers automated host reboot workflows
- Waits for callback before continuing

#### Zabbix
**Authentication**: API Key in `X-API-Key` header
**Endpoints**: `/api/zabbix/*`
- Trigger monitoring and reboots from external monitoring
- Check monitoring status
- Integration health checks

## Security Architecture

### Authentication Layers

1. **Session-Based Auth** (Web & TUI):
   - express-session with httpOnly cookies
   - 24-hour session timeout with rolling refresh
   - LDAP integration with group validation (`ADMIN_GROUP`)
   - Local admin fallback

2. **API Key Auth** (External integrations):
   - Zabbix endpoints use `X-API-Key` header
   - Separate from session auth
   - Configured in environment variables

### Authorization

**Group-Based Access**:
- All users must be members of the configured `ADMIN_GROUP` group
- Verified during LDAP authentication
- No role-based permissions (all authenticated users have same access)

**Public Endpoints** (no auth required):
- `/api/health` - Health check
- `/api/logs/errors` - Error logs for external monitoring
- `/api/reports/*` - Usage reports

### Security Middleware

**security.middleware.js**:
- Security headers (X-Frame-Options, X-Content-Type-Options, etc.)
- CORS configuration
- Rate limiting (future enhancement)

**Sensitive Data Handling**:
- Passwords never stored (validated via `su` command)
- Tokens in environment variables (not committed to repo)
- Session secrets configurable

## Build & Deployment

### Build Process

```bash
# Development
npm run dev          # Vite dev server (port 5173)
npm start            # Backend server (port 3001)

# Production
npm run build        # Build frontend → dist/
npm run build    # Fix file ownership (webmanage:webmanage)
```

### Build Configuration

**Vite** (`vite.config.ts`):
- React plugin with Fast Refresh
- TypeScript path aliases
- Production optimizations

**PostCSS** (`postcss.config.js`):
```javascript
plugins: [
  postcssImport,      // @import support
  postcssNesting,     // Nested rules
  tailwindcss,        // Tailwind processing
  autoprefixer        // Vendor prefixes
]
```

**Tailwind** (`tailwind.config.js`):
- Custom enterprise color palette
- Dark mode support (class-based)
- Custom animations and utilities
- JIT compilation

### Deployment Architecture

```
Production Server (localhost:3001)
├── /opt/lsf-webmanage/  # Application root
│   ├── dist/                          # Built frontend (served static)
│   ├── src/server/                    # Backend code
│   ├── data/                          # Runtime data
│   └── bash/                          # Admin scripts
├── /var/lib/lsf-webmanage/               # Local session SQLite storage
│   └── sessions.sqlite
├── /var/log/lsf-webmanage/             # Logs directory
│   ├── manage.log
│   ├── error.log
│   └── reports/                       # Usage data
└── SSL Certificates in cert/
```

**Process Management**:
- Backend runs as Node.js process (port 3001)
- Frontend served as static assets via Express
- HTTPS termination at reverse proxy/load balancer
- Session store uses SQLite on local disk (`SESSION_DB_DIR=/var/lib/lsf-webmanage`), not on NFS-backed storage

## Performance Considerations

### Frontend Optimizations
- React.memo() for expensive components
- Lazy loading for large tables
- Skeleton loaders for better perceived performance
- Debounced auto-refresh intervals

### Backend Optimizations
- Parallel GPU status queries (Promise.all)
- Report caching (weekly/monthly aggregations)
- In-memory notification batching
- Efficient log file parsing

### Scalability Patterns
- Stateless API endpoints (except session storage)
- JSON file storage suitable for moderate scale
- External monitoring offloaded to specialized systems
- Notification batching reduces API call volume

## Error Handling

### Frontend
- ErrorBoundary component catches React errors
- Toast notifications for user-facing errors
- Automatic session expiration handling
- Graceful degradation for failed operations

### Backend
- Centralized error middleware
- Structured error responses
- Detailed logging with context
- Retry logic for external API calls (Tower, webhooks, SMTP)

## Testing Strategy

### Automated Coverage (Current)
- Vitest + V8 coverage framework for backend and frontend modules
- Route contract tests for `/api/auth`, `/api/execute` flows, Zabbix routes, reports routes, health routes, and logs routes
- Middleware tests for session auth and API-key rate limiting/authentication
- Utility/service tests for shell command mapping, LSF parsing, action mapping, log parsing, and auth service behavior
- Frontend tests for `useAutoRefresh`, `useCommandExecution`, and API client request/error handling
- CI pipeline in `.github/workflows/ci.yml` running lint, coverage tests, and production build on push/PR

### Remaining Gaps
- `hostMonitoringManager` state-machine and persistence edge cases
- `command.service.js` orchestration path coverage
- Notification channel delivery behavior (`webhook`, `email`) with integration fixtures
- UI component rendering behavior and end-to-end browser flows
- Performance/regression benchmarks under sustained load

## Key Design Decisions

### Why Unified Backend?
- Reduces code duplication between Web and TUI
- Ensures consistent behavior across interfaces
- Simplifies maintenance and feature additions
- Single source of truth for business logic

### Why Session-Based Auth?
- Better security than token-based for web apps
- Built-in support in Express
- Natural fit for admin-facing tool
- Easier session management and expiration

### Why JSON Files Instead of Database?
- Simpler deployment (no DB server required)
- Adequate for current scale
- Easy backup and inspection
- Sufficient durability for monitoring state

### Why Email as Primary Notification?
- Reaches the operations mailing list without extra infrastructure
- No bot tokens or channel setup to maintain
- Reliable delivery
- Easy integration with existing workflows

---

**Last Updated**: February 2026  
**Next Review**: After major architectural changes
