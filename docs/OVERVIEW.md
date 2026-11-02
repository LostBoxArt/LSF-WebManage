# LSF-WebManage Project Overview

## Project Description

LSF-WebManage is a comprehensive web-based interface for managing and monitoring HPC (High Performance Computing) infrastructure. It provides both a modern web UI and a terminal user interface (TUI) for system administration tasks, with a focus on reliability, security, and operational efficiency.

**Current Version:** Alpha (0.0.x) — APIs and configuration may change
**Primary Users:** System administrators, HPC infrastructure managers, IT operations staff
**Deployment:** http://localhost:3001

## Core Capabilities

### 1. Host Management
- **Host Workspace**: Unified host-centric console for search, status inspection, and state-changing operations
- **Host Control**: Open and close hosts for job scheduling with explicit review
- **Automated Monitoring**: Track hosts until all jobs complete with optional automated reboots
- **State Persistence**: Monitoring sessions survive server restarts

### 2. Job Management
- **Job Queue Visibility**: View all running and pending jobs across the cluster
- **User Attribution**: Track jobs by user and lab affiliation
- **Resource Utilization**: Monitor CPU, memory, and GPU usage per job

### 3. Storage & GPFS Operations
- **Health Monitoring**: Real-time GPFS health status with cluster-first summaries
- **Event Resolution**: View and resolve GPFS events with explicit node scope preview
- **Service Control**: Start/restart GPFS services across nodes

### 4. GPU Monitoring
- **GPU Status**: Per-host GPU utilization tracking via `nvidia-smi`
- **Parallel Queries**: Efficient SSH-based parallel status collection
- **Utilization Metrics**: GPU usage, memory allocation, and availability

### 5. Reports & Analytics
- **Automated Collection**: 15-minute snapshots of job and host utilization
- **Historical Reports**: Weekly and monthly aggregated usage statistics
- **Export Capabilities**: CSV exports for external analysis
- **Lab Attribution**: Usage tracking by laboratory/department

### 6. Notification System
- **Email Delivery**: Host actions, monitoring completions, status changes, and alerts are sent by email
- **Immediate Delivery**: Notification batching is disabled for production host-management events
- **Priority Classification**: Four-level priority system preserved for event severity
- **Persistent History**: Searchable notification archive

### 7. Infrastructure Context
- **Grafana-backed Summary**: Read-only cluster-wide demand, compute, storage, and facility signals on `Overview`
- **Operator-first Layout**: Infrastructure context is condensed into glanceable cards instead of embedding a dashboard
- **Strict Separation**: These metrics add context only and do not drive host actions

## Architecture Overview

### Technology Stack
- **Frontend**: React 18 + TypeScript + Vite
- **Backend**: Node.js 20+ with Express.js
- **Styling**: Tailwind CSS with custom enterprise theme
- **Authentication**: Session-based with LDAP integration
- **Build System**: Vite with PostCSS and Tailwind

### Key Design Principles
1. **Unified Backend**: Single API serves both web and terminal interfaces
2. **Security First**: LDAP authentication with group-based authorization
3. **Operational Safety**: Enhanced validation and confirmation workflows
4. **Real-time Updates**: Server-Sent Events (SSE) for live status streaming
5. **State Persistence**: Critical monitoring state survives restarts
6. **Desktop Operations First**: Authenticated UI is optimized for dense desktop workflows, not mobile

## Current Features (Production)

### Authentication & Security
- ✅ LDAP integration with `ADMIN_GROUP` group requirement
- ✅ Local admin fallback for emergency access
- ✅ Session-based authentication with configurable timeouts
- ✅ API key authentication for external integrations (Zabbix)

### Host Operations
- ✅ Unified `Hosts` workspace for search, selection, inspection, and action review
- ✅ Open/Close hosts with reason attribution
- ✅ Monitor hosts until jobs complete
- ✅ Automated reboots via Tower Automation integration
- ✅ Force restart capability for stuck monitoring sessions

### Monitoring & Alerts
- ✅ Overview landing page for cluster state and operator priorities
- ✅ `Free` hosts overview card for `ok/open` hosts with zero running jobs
- ✅ Background host availability monitoring (configurable intervals)
- ✅ Automatic alerts on host status changes
- ✅ Real-time job queue monitoring
- ✅ GPU utilization tracking across cluster
- ✅ GPFS health monitoring

### Reporting
- ✅ Automated 15-minute usage snapshots
- ✅ Weekly and monthly aggregated reports
- ✅ CSV export for Excel/external tools
- ✅ User and lab-based attribution
- ✅ Host utilization breakdown

### Integrations
- ✅ IBM Spectrum LSF job scheduler
- ✅ Ansible Tower for automated reboots
- ✅ Zabbix monitoring system (API key auth)
- ✅ Email notifications
- ✅ Webhook support for external monitoring
- ✅ Optional Inventory metadata enrichment for Host Detail (rack, chassis, model, serial, lifecycle)

### Terminal UI (TUI)
- ✅ Full feature parity with web interface
- ✅ Interactive menu-driven mode
- ✅ Direct command-line execution
- ✅ Batch operation support
- ✅ Unified backend architecture

## Project Structure

```
LSF-WebManage/
├── src/
│   ├── server/               # Backend server
│   │   ├── api/routes/       # API endpoints
│   │   ├── services/         # Business logic
│   │   ├── utils/            # Utilities and helpers
│   │   ├── middleware/       # Express middleware
│   │   └── config/           # Configuration files
│   ├── components/           # React components
│   ├── hooks/                # Custom React hooks
│   ├── utils/                # Frontend utilities
│   └── assets/               # Static assets
├── bash/                     # System administration scripts
│   ├── check.sh              # Host status checking
│   ├── monitor_host.sh       # Host monitoring initiation
│   ├── gphealth.sh           # GPFS health checking
│   └── log_utils.sh          # Logging utilities
├── TUI/                      # Terminal User Interface
│   ├── bin/manage-cli.js     # CLI entry point
│   └── src/commands/         # TUI command handlers
├── docs/                     # Documentation (you are here)
├── data/                     # Runtime data storage
│   ├── monitoring-state.json # Persistent monitoring state
│   └── monitoring-history.json
└── dist/                     # Built frontend assets
```

## Recent Major Updates

### October 2025 - Monitoring System Fixes
- **Critical Fix**: Changed to monitor **running jobs only** (RUN column), not total jobs
- **Timeout Update**: Increased from 24 hours to 2 weeks (matching max cluster job runtime)
- **Timeout Handler**: Now completes monitoring if host reaches 0 jobs during timeout
- **Force Restart**: Added capability to restart stuck monitoring sessions

### Recent Features Added
- **Operations Console Redesign**: Task-oriented shell with `Overview`, `Hosts`, `Monitoring`, `GPFS`, and `Reports`
- **Overview Refinement**: Click-through summary cards for `Closed`, `Busy`, `Full`, `Unavailable`, and `Free`
- **Monitoring Page Inline Jobs**: Click a host in the monitoring sessions table to view running jobs directly within the page
- **Infrastructure Signals**: Grafana-backed cluster context for load, compute usage, storage health, and facility capacity
- **Selection-First Host Actions**: Explicit action review with safer defaults and clearer scope
- **Inventory Host Context**: Host Detail can deep-link into Inventory and show asset metadata without changing operational truth
- **Tower Integration**: Automated reboot workflows with callback handling
- **Zabbix Integration**: API key-based authentication for external monitoring triggers
- **Enhanced Notifications**: Unified notification service with batching and priority routing
- **State Persistence**: Monitoring sessions survive server restarts
- **CSV Exports**: Report download functionality for Excel integration
- **Command Hardening**: Host/user inputs are validated and safely quoted before shell-backed execution
- **Safer Auto-Refresh**: UI refresh loops enforce a 30-second minimum interval and do not overlap runs

## Problem Space Addressed

### Before LSF-WebManage
1. **Manual Administration**: Required command-line expertise and multiple terminal sessions
2. **Limited Visibility**: No centralized view of system state
3. **Error-Prone**: Complex commands vulnerable to typos and mistakes
4. **Communication Gaps**: Manual documentation of system changes
5. **Time-Consuming**: Manual checking of host status and job completion

### With LSF-WebManage
1. **Centralized Interface**: Single operations console for all major workflows
2. **Real-Time Monitoring**: Live status updates and automated tracking
3. **Automated Workflows**: Hands-free host maintenance with automated reboots
4. **Comprehensive Logging**: Automatic audit trail of all actions
5. **Team Collaboration**: Shared visibility and standardized procedures

## Key Benefits

### For System Administrators
- **Efficiency**: Streamlined workflows reduce time spent on routine tasks
- **Safety**: Validation and confirmation prevent accidental mistakes
- **Visibility**: Real-time dashboards replace manual status checks
- **Automation**: Set-and-forget monitoring with automatic notifications

### For Operations Teams
- **Accessibility**: Intuitive interface lowers the learning curve
- **Transparency**: Clear audit trails and action history
- **Flexibility**: Both web and terminal interfaces for different workflows
- **Reliability**: State persistence ensures no lost monitoring sessions

### For the Organization
- **Compliance**: Complete audit logging of all system changes
- **Efficiency**: Reduced downtime through automated monitoring
- **Knowledge Sharing**: Standardized procedures reduce reliance on individual expertise
- **Analytics**: Usage reports inform capacity planning decisions

## Development Status

### Active Development Areas
- **Release Validation**: Structured review of the redesigned console before replacing the current version
- **Performance Optimization**: Improved response times under load
- **Enhanced Security**: Continuous dependency updates and security hardening
- **Additional Integrations**: Expanding monitoring and alerting capabilities
- **User Experience**: Refinements based on administrator feedback

### Stable & Production-Ready
- Core host management features
- Monitoring and alerting systems
- Authentication and authorization
- Reporting and analytics
- All external integrations (Tower, Zabbix)

### Quality & Testing
- Automated Vitest suite for backend routes/middleware/utilities and core frontend hooks
- CI workflow enforces `lint + test coverage + build` on push and pull requests
- Local pre-merge gate available via `npm run test:ci`
- External-system behavior (LSF/Tower/Zabbix delivery) still requires targeted smoke checks in real environments

## Documentation Structure

This documentation is organized by topic for easy navigation:

- **[OVERVIEW.md](OVERVIEW.md)** ← You are here
- **[ARCHITECTURE.md](ARCHITECTURE.md)** - Technical architecture and design patterns
- **[API-REFERENCE.md](API-REFERENCE.md)** - Complete API documentation
- **[MONITORING.md](MONITORING.md)** - Monitoring systems and workflows
- **[NOTIFICATIONS.md](NOTIFICATIONS.md)** - Notification and alerting systems
- **[BASH-INTEGRATION.md](BASH-INTEGRATION.md)** - Bash script integration
- **[TUI-GUIDE.md](TUI-GUIDE.md)** - Terminal UI comprehensive guide
- **[LSF-INTEGRATION.md](LSF-INTEGRATION.md)** - IBM Spectrum LSF integration
- **[THEMING.md](THEMING.md)** - UI theming and styling guide
- **[TROUBLESHOOTING.md](TROUBLESHOOTING.md)** - Common issues and solutions
- **[DEVELOPMENT.md](DEVELOPMENT.md)** - Development setup and guidelines
- **[ADAPTING.md](ADAPTING.md)** - Site assumptions, configuration knobs and workarounds
- **[INVENTORY.md](INVENTORY.md)** - Optional Inventory integration contract (upstream service not published yet)

### External Integration Docs
- **[zabbix-integration.md](zabbix-integration.md)** - Zabbix integration details
- **[ZABBIX-QUICK-START.md](ZABBIX-QUICK-START.md)** - Quick setup guide
- **[HW-STATE.md](HW-STATE.md)** - Hardware state reports from vendor APIs
- **[POWER-USAGE-API-IMPLEMENTATION.md](POWER-USAGE-API-IMPLEMENTATION.md)** - Power usage reporting API

## Getting Started

### For Users
1. Navigate to http://localhost:3001
2. Log in with your system credentials (requires `admins` group membership)
3. Use the command menu (⌘K or Ctrl+K) for quick navigation
4. Explore the different features from the navigation menu

### For Developers
1. See **[DEVELOPMENT.md](DEVELOPMENT.md)** for setup instructions
2. Review **[ARCHITECTURE.md](ARCHITECTURE.md)** for system design
3. Check **[API-REFERENCE.md](API-REFERENCE.md)** for API endpoints
4. Run `npm run test:ci` before pushing changes

### For TUI Users
1. See **[TUI-GUIDE.md](TUI-GUIDE.md)** for terminal interface usage
2. Install via `cd TUI && npm install`
3. Run interactively: `./bin/manage-cli.js`

## Support & Contact

- **Production URL**: http://localhost:3001
- **Logs**: `/var/log/lsf-webmanage/manage.log`
- **Data Directory**: `/opt/lsf-webmanage/data/`
- **Email**: `admin@example.com`

## Version History

See [CHANGELOG.md](../CHANGELOG.md) for the release history.

---

**Last Updated**: February 2026  
**Status**: Alpha
