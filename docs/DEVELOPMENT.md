# Development Guide

## Overview

This guide covers development setup, workflows, and guidelines for contributing to the LSF-WebManage project.

---

## Prerequisites

### System Requirements

- **Node.js**: 22.12 or higher (production runtime needs 20+ for nodemailer 10; the Vitest 5 test runner needs 22.12+)
- **npm**: 9.x or higher (comes with Node.js)
- **Git**: For version control
- **System Access**: system-account authentication infrastructure
- **LSF Access**: IBM Spectrum LSF for testing
- **SSH Access**: For GPU status checks

### Operating System

Developed and tested on:
- Linux (RHEL/CentOS 9.x)
- Should work on macOS and other Linux distributions
- Windows via WSL2

---

## Initial Setup

### 1. Clone Repository

```bash
git clone <repository-url>
cd LSF-WebManage
```

### 2. Install Dependencies

```bash
# Install main project dependencies
npm install

# Install TUI dependencies
cd TUI
npm install
cd ..
```

### 3. Configure Environment

**Server Configuration**: copy `.env.example` to `.env` and edit the values;
`src/server/config/server.config.js` only reads those variables. Start with
`node --env-file=.env src/server/index.js`.

**Key settings**: `PORT`, `SESSION_SECRET`, `ADMIN_GROUP`, `SMTP_*`,
`TOWER_*`, `ZABBIX_*`, `GRAFANA_*` — see `.env.example`.

### 4. Setup Local Admin (Optional)

```bash
node --env-file=.env src/server/index.js  # then:
npm run setup-admin -- 'your-password'
```

This syncs the local admin hash with the current test/emergency password stored in `.env`.
Keep these values aligned:
- `WEB_MANAGE_LOCAL_ADMIN_USERNAME`

If you need temporary local-admin logins without replacing `admin`, set `LOCAL_ADMIN_EXTRA_USERS` in the runtime environment:
```bash
LOCAL_ADMIN_EXTRA_USERS='demo:$2b$10$...;qa:$2b$10$...'
```

---

## Development Workflow

### Running Development Server

**Backend** (Terminal 1):
```bash
node --env-file=.env src/server/index.js
```
- Runs Express server on port 3001
- Auto-restarts on file changes (if using nodemon)

**Frontend** (Terminal 2):
```bash
npm run dev
```
- Runs Vite dev server on port 5173
- Hot module replacement (HMR) enabled
- Auto-reloads on file changes

**Access**:
- Frontend: http://localhost:5173
- Backend API: http://localhost:3001/api

### Authenticated UI Reality Check

The authenticated web experience is now the redesigned operations console exposed through `src/components/operations/OperationsConsole.tsx`.

When changing authenticated UI behavior:
- validate the section you touched inside the operations console
- do not rely on stale assumptions from the older menu-driven shell
- keep shared backend behavior aligned with the TUI

### Building for Production

```bash
# Build frontend
npm run build

# Build the frontend
npm run build

# Start production server
npm start
```

**Output**: `dist/` directory contains built assets

**Important build side effects**:
- `npx update-browserslist-db@latest` runs Browserslist DB updates and can change `package-lock.json` (`caniuse-lite` version drift).
- `dist/index.html` asset hash references may change after each build.
- Treat these as generated artifacts; commit them only when the task explicitly requires build outputs or dependency metadata refresh.

---

## Project Structure

```
LSF-WebManage/
├── src/
│   ├── server/              # Backend code
│   │   ├── api/routes/      # Express routes
│   │   ├── services/        # Business logic
│   │   ├── utils/           # Utilities
│   │   ├── middleware/      # Express middleware
│   │   └── config/          # Configuration
│   ├── components/          # React components
│   ├── hooks/               # Custom React hooks
│   ├── utils/               # Frontend utilities
│   ├── assets/              # Static assets
│   └── types/               # TypeScript types
├── bash/                    # System scripts
├── TUI/                     # Terminal interface
├── docs/                    # Documentation
├── data/                    # Runtime data
└── dist/                    # Built assets
```

---

## Code Style & Standards

### TypeScript

**Configuration**: `tsconfig.json`

```json
{
  "compilerOptions": {
    "strict": true,
    "target": "ES2020",
    "module": "ESNext"
  }
}
```

**Best Practices**:
- Use explicit types (avoid `any`)
- Define interfaces for props and data
- Use type guards for runtime checks

**Example**:
```typescript
interface HostData {
  hostname: string;
  status: 'ok' | 'closed_Adm' | 'unavail';
  runningJobs: number;
  reason?: string;
}

const parseHost = (data: unknown): HostData => {
  // Type validation and parsing
};
```

### React Components

**Naming**: PascalCase for components
```typescript
// Good
const HostStatusTable: React.FC<Props> = ({ data }) => {};

// Avoid
const host_status_table = () => {};
```

**Props Interface**:
```typescript
interface ComponentProps {
  data: HostData[];
  onAction: (host: string) => void;
  isLoading?: boolean;  // Optional props use ?
}
```

**Hooks**:
```typescript
// Custom hooks start with "use"
const useHostStatus = () => {
  const [data, setData] = useState<HostData[]>([]);
  // ...
  return { data, refetch };
};
```

### JavaScript/Node.js

**ES Modules**: Use import/export (not require)
```javascript
// Good
import { executeCommand } from './shell.js';

// Avoid
const { executeCommand } = require('./shell');
```

**Async/Await**: Prefer over callbacks/promises
```javascript
// Good
const data = await fetchData();

// Avoid
fetchData().then(data => {});
```

### CSS/Tailwind

**Utility-First**:
```tsx
// Good
<div className="flex items-center gap-4 p-4 bg-enterprise-700">

// Avoid custom CSS when utilities work
<div className="custom-container">
```

**Component Classes**:
Only for truly reusable patterns
```css
@layer components {
  .btn-primary {
    @apply px-4 py-2 bg-enterprise-500 text-white rounded-md;
  }
}
```

---

## Testing

### Automated Test Suite

The project now includes a Vitest-based suite for backend and frontend contracts.

**Run all tests**:
```bash
npm test
```

**CI-equivalent local check**:
```bash
npm run test:ci
```

### Release Gate for the Redesigned Console

Before replacing the current authenticated version, run:

```bash
npm run lint
npx tsc --noEmit
npm run test:ci
npm run build
```

Then walk the affected console surfaces by hand, because lint/build/test alone will not catch:
- dead-click feedback gaps
- misleading overview metrics
- wrong priority signals
- bad scope defaults in host actions
- environment-specific system-account/GPFS/runtime issues

**Watch mode**:
```bash
npm run test:watch
```

**Coverage report**:
```bash
npm run test:coverage
```

### What Is Covered

- API route contracts for `auth`, `commands`, and `zabbix` routers
- Auth/API-key middleware behavior
- LSF wrapper parsing and command construction
- Shell command hardening for host-sensitive operations
- Log parsing behavior
- Frontend command hooks and API client error handling
- Auto-refresh timing guards and failure shutdown behavior

See `tests/README.md` for the detailed test matrix and design notes.

### Linting

```bash
npm run lint
```

### Manual Smoke Checklist (Post-Deploy)

Automated tests reduce manual QA load, but production integration still needs a short smoke run:

**Authentication & Session**:
- [ ] Local admin login
- [ ] system-account login
- [ ] Session persistence after page reload
- [ ] Logout

**Host Management**:
- [ ] Open hosts
- [ ] Close hosts
- [ ] Start monitor-host flow
- [ ] Check closed/unavailable host views

**Notifications & Integrations**:
- [ ] Email notifications
- [ ] Zabbix monitor endpoint (with API key)
- [ ] Tower callback processing

### Quick Manual Probes

**API probes**:
```bash
# Login
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -c cookies.txt \
  -d '{"username":"admin","password":"..."}'

# Execute command
curl -X POST http://localhost:3001/api/execute \
  -H "Content-Type: application/json" \
  -b cookies.txt \
  -d '{"command":"check_closed_hosts"}'
```

---

## Debugging

### Backend Debugging

**Enable Debug Logging**:
```bash
LOG_LEVEL=DEBUG npm start
```

**Node.js Inspector**:
```bash
node --inspect src/server/index.js
# Open chrome://inspect in Chrome
```

**Console Logging**:
```javascript
console.log('[DEBUG]', { variable, context });
console.error('[ERROR]', error.message, error.stack);
```

### Frontend Debugging

**React DevTools**: Install browser extension

**Console Logging**:
```typescript
console.log('[Component]', { state, props });
```

**Network Tab**: Monitor API calls

**Breakpoints**: Use browser debugger

---

## Common Development Tasks

### Production Deploy

No deploy script is bundled. A production update is the same sequence as a local one, run on the application server:

1. `git pull --ff-only` in the checkout.
2. `npm ci` (rebuilds the native `sqlite3` module against the host's GLIBC).
3. `npm run build`.
4. Restart the service.

Run repository and deploy steps as the account that owns the checkout, not as `root` or a personal user. Stop the service before reinstalling when the native SQLite module is in use. Keep `SESSION_DB_DIR` on local disk (recommended: `/var/lib/lsf-webmanage`), not on shared storage.

**Usage** (on the application server):
```bash
# Stop before reinstalling the native SQLite module
systemctl stop lsf-webmanage.service

# Repo update + build as the service account
runuser -l webmanage -c 'cd /opt/lsf-webmanage && git pull --ff-only && npm ci && npm run build'

# Start as root (systemd context)
systemctl start lsf-webmanage.service

# Service verify (root/systemd)
systemctl status lsf-webmanage.service --no-pager -n 30

# Verify backend health + session DB path
curl -sSI http://127.0.0.1:3001/api/health | head -n 1
systemctl show lsf-webmanage.service -p Environment --no-pager | tr ' ' '\n' | grep '^SESSION_DB_DIR='
```

**Secrets handling**:
- Keep production-only credentials in `/opt/lsf-webmanage/.env`.
- Do not commit `.env`; use local-only values and rotate when changed/shared.

**Inventory integration settings**:
- `INVENTORY_ENABLED=true`
- `INVENTORY_BASE_URL=https://inventory.example.com`
- `INVENTORY_INTEGRATION_TOKEN=...`
- `INVENTORY_TIMEOUT_MS=5000`
- `INVENTORY_CACHE_TTL_MS=60000`

**Grafana infrastructure summary settings**:
- `GRAFANA_INFRA_ENABLED=true`
- `GRAFANA_BASE_URL=https://grafana.example.com:3001`
- `GRAFANA_ORG_ID=1`
- `GRAFANA_USERNAME=...` or `GRAFANA_SERVICE_TOKEN=...`
- `GRAFANA_PASSWORD=...` when using username/password auth
- `GRAFANA_TIMEOUT_MS=8000`
- `GRAFANA_CACHE_TTL_MS=60000`
- `GRAFANA_ZABBIX_DATASOURCE_NAME=Zabbix`
- `GRAFANA_ELASTICSEARCH_DATASOURCE_NAME=elasticsearch`

Staging-only fallback:
- `GRAFANA_INSECURE_SKIP_TLS_VERIFY=true`

Use the TLS bypass only when the staging host does not trust the Grafana certificate chain yet. Do not rely on it by default in production.

### Adding a New API Endpoint

1. **Create Route** (`src/server/api/routes/`):
```javascript
// newFeature.js
import express from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';

const router = express.Router();

router.get('/feature', requireAuth, async (req, res) => {
  try {
    const result = await doSomething();
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
```

2. **Register Route** (`src/server/app.js`):
```javascript
import newFeatureRoutes from './api/routes/newFeature.js';
app.use('/api/feature', newFeatureRoutes);
```

3. **Test**:
```bash
curl http://localhost:3001/api/feature -b cookies.txt
```

Inventory integration example:

```bash
curl -b cookies.txt http://localhost:3001/api/inventory-context/node056 | jq
```

### Adding a New React Component

1. **Create Component**:
```tsx
// src/components/NewFeature.tsx
import React from 'react';

interface NewFeatureProps {
  data: string[];
}

const NewFeature: React.FC<NewFeatureProps> = ({ data }) => {
  return (
    <div className="p-4 bg-enterprise-700 rounded-lg">
      {data.map(item => <div key={item}>{item}</div>)}
    </div>
  );
};

export default NewFeature;
```

2. **Import and Use**:
```tsx
import NewFeature from './components/NewFeature';

<NewFeature data={someData} />
```

### Adding a New Bash Script

1. **Create Script** (`bash/newscript.sh`):
```bash
#!/bin/bash

function new_operation() {
    local param="$1"
    # Implementation
    echo "Result: $param"
}

new_operation "$@"
```

2. **Make Executable**:
```bash
chmod +x bash/newscript.sh
```

3. **Map in shell.js**:
```javascript
if (command.startsWith('new_command')) {
  modifiedCommand = `${BASH_DIR}/newscript.sh ${command.replace('new_command', '')}`;
}
```

### Adding a New Notification Channel

1. **Implement Channel** (`src/server/utils/notificationService.js`):
```javascript
async function sendToNewChannel(notification) {
  // Implementation
}

export { sendToNewChannel };
```

2. **Register Channel** (`src/server/utils/notificationConfig.js`):
```javascript
channels: {
  newchannel: {
    enabled: true,
    config: { /* settings */ }
  }
}
```

---

## Build Process

### Frontend Build

**Vite Configuration** (`vite.config.ts`):
```typescript
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: 'terser'
  }
});
```

**Build Steps**:
1. TypeScript compilation
2. Tailwind CSS processing
3. Asset bundling
4. Minification
5. File ownership fix

### PostCSS Pipeline

```
Source CSS → PostCSS Import → PostCSS Nesting → Tailwind → Autoprefixer → Output
```

---

## Deployment

### Production Checklist

- [ ] Update dependencies: `npm audit fix`
- [ ] Build frontend: `npm run build`
- [ ] Fix file ownership: `npm run build`
- [ ] Review configuration (secrets, tokens)
- [ ] Test authentication
- [ ] Verify LSF connectivity
- [ ] Check log file permissions
- [ ] Test SSL certificates
- [ ] Verify backup procedures

### Environment Variables

**Recommended for Production**:
```bash
export NODE_ENV=production
export LOG_LEVEL=INFO
export SERVER_BASE_URL=http://localhost:3001
export TOWER_CALLBACK_URL=http://localhost:3001/api/health/tower/callback
export SESSION_DB_DIR=/var/lib/lsf-webmanage
export POWER_REPORT_DIR=/var/log/lsf-webmanage/reports
export POWER_REPORT_GENERATOR_SCRIPT=/opt/lsf-webmanage/scripts/all_vendor_power_cpu_report.py
export POWER_REPORT_GENERATOR_TIMEOUT_MS=300000
export POWER_REPORT_SCHEDULE_ENABLED=true
export POWER_REPORT_SCHEDULE_INTERVAL_MS=900000
export GRAFANA_INFRA_ENABLED=true
export GRAFANA_BASE_URL=https://grafana.example.com:3001
export GRAFANA_ORG_ID=1
export GRAFANA_TIMEOUT_MS=8000
export GRAFANA_CACHE_TTL_MS=60000
```

`SESSION_DB_DIR` requirement:
- Must be local disk (XFS/ext4) due SQLite file-lock semantics.
- Do not set it to a shared NFS mount; this can trigger repeated `SQLITE_BUSY` crashes.

### Power report generation cadence

Power reports are refreshed by the backend process itself when `POWER_REPORT_SCHEDULE_ENABLED=true`.
The default schedule is every 15 minutes (`POWER_REPORT_SCHEDULE_INTERVAL_MS=900000`).

The single-host endpoint also supports on-demand refresh for immediate checks:

```bash
curl -H "x-client-type: tui" "http://localhost:3001/api/power-usage/node056?live=true"
```

### File Permissions

**Critical**:
```bash
# All files owned by webmanage:webmanage
chown -R webmanage:webmanage /opt/lsf-webmanage

# Scripts executable
chmod +x bash/*.sh

# Logs writable
chmod 755 /var/log/lsf-webmanage
```

---

## Git Workflow

### Branch Strategy

- `main` - Production-ready code
- `develop` - Integration branch
- `feature/*` - New features
- `fix/*` - Bug fixes
- `hotfix/*` - Production fixes

### Commit Messages

**Format**:
```
<type>: <subject>

<body>

<footer>
```

**Types**:
- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation
- `style`: Formatting
- `refactor`: Code restructuring
- `test`: Tests
- `chore`: Maintenance

**Example**:
```
fix: Correct RUN column parsing in host monitoring

Changed from NJOBS (column 4) to RUN (column 5) to properly
track running jobs, excluding suspended jobs.

Fixes #123
```

---

## Best Practices

### Security

1. **Never commit secrets**: Use environment variables
2. **Validate all inputs**: Server-side validation required
3. **Sanitize shell commands**: Escape special characters
4. **Use parameterized queries**: For any future DB integration
5. **Audit logging**: Log all state-changing operations

### Performance

1. **Minimize bundle size**: Code splitting, lazy loading
2. **Optimize images**: Compress and use appropriate formats
3. **Cache when possible**: API responses, computed data
4. **Debounce expensive operations**: User input, API calls
5. **Monitor memory usage**: Watch for leaks in long-running processes

### Code Quality

1. **DRY**: Don't Repeat Yourself
2. **Single Responsibility**: One purpose per function/component
3. **Meaningful Names**: Clear, descriptive variable/function names
4. **Error Handling**: Always handle errors gracefully
5. **Comments**: Explain *why*, not *what*

---

## Troubleshooting Development Issues

### Port Already in Use

```bash
# Find process using port 3001
lsof -i :3001

# Kill process
kill -9 <PID>
```

### Dependencies Won't Install

```bash
# Clear npm cache
npm cache clean --force

# Remove node_modules and reinstall
rm -rf node_modules package-lock.json
npm install
```

### Vite Build Errors

```bash
# Clear Vite cache
rm -rf node_modules/.vite

# Restart dev server
npm run dev
```

### TypeScript Errors

```bash
# Check for errors
npx tsc --noEmit

# Generate types
npm run build
```

---

## Resources

### Internal Documentation

- [OVERVIEW.md](OVERVIEW.md) - Project overview
- [ARCHITECTURE.md](ARCHITECTURE.md) - System architecture
- [API-REFERENCE.md](API-REFERENCE.md) - API documentation

### External Resources

- [React Documentation](https://react.dev/)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/)
- [Tailwind CSS](https://tailwindcss.com/docs)
- [Vite Guide](https://vitejs.dev/guide/)
- [Express.js](https://expressjs.com/)
- [IBM Spectrum LSF](https://www.ibm.com/docs/en/spectrum-lsf)

---

## Getting Help

### Logs

- Application: `/var/log/lsf-webmanage/manage.log`
- Errors: `/var/log/lsf-webmanage/error.log`
- TUI: `TUI/bin/manage-cli.log`

### Debug Mode

```bash
LOG_LEVEL=DEBUG npm start
```

### Contact

- Security reports: see [SECURITY.md](../SECURITY.md)
- Issues and feature requests: GitHub issue tracker

---

**Last Updated**: February 2026  
**Node Version**: 22.12+ (toolchain); server runtime 20+  
**Status**: Active Development
