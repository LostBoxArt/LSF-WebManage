# Test Suite

Maintenance coverage includes scheduler aliases, conflicting persisted plans, stale cancellations, malformed counts, late workflow results and terminal polling. Availability tests verify interval units and the empty-state sentinel. The dashboard tests cover partial refresh failures and recovery. The quickstart check needs both lockfiles installed. It verifies the server version and exercises terminal text and JSON status against a loopback instance with temporary credentials.

## Goals

- Catch backend contract regressions before release.
- Validate frontend command/auth behavior without manual browser checks.
- Keep all external HPC integrations mocked so tests run in CI.

## Run

```bash
npm ci
npm ci --prefix TUI
npm test
```

Watch mode:

```bash
npm run test:watch
```

Coverage report:

```bash
npm run test:coverage
```

Local verification after installing both sets of dependencies. Run the quickstart test in a disposable checkout without an existing `.env` or cluster tools. It creates temporary credentials, starts loopback servers and verifies both the default console API and read-only snapshots.

```bash
npm run test:ci
python3 scripts/check-docs.py
python3 -m unittest discover -s tests/python
npm run build
python3 tests/quickstart.py
```

## Current Coverage Focus

- `src/components/operations/OperationsConsole.tsx` critical interaction flows and confirmation states.
- `src/server/middleware/*` auth + API key gating behavior.
- `src/server/api/routes/auth.js` login flow and fallback logic.
- `src/server/api/routes/commands.js` request validation and command dispatch.
- `src/server/api/routes/zabbix.js` request validation and monitoring launch flow.
- `src/server/services/log.service.js` log parsing robustness.
- `src/server/utils/lsfCommands.js` LSF parsing and command-building logic.
- `src/server/utils/shell.js` shell command mapping and hostname validation.
- `src/hooks/useCommandExecution.ts` command lifecycle and auth-expiry handling.
- `src/hooks/useOperationsConsoleData.ts` shared refresh and aggregation behavior.
- `src/lib/api.ts` frontend API request/error contracts.

## Before a rollout

Automated tests do not exercise a real scheduler, controller or appliance. Combine them with the [staging checklist](../docs/STAGING-CHECKLIST.md). See also [`../CONTRIBUTING.md`](../CONTRIBUTING.md).
