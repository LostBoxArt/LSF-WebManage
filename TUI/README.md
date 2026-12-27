# LSF-WebManage terminal client

Run from the repository root:

```bash
npm ci --prefix TUI
node TUI/bin/manage-cli.js --help
```

The client uses a privileged shared token. Configure the endpoint and `TUI_CLIENT_TOKEN` using the [terminal manual](../docs/TUI-GUIDE.md) before running `node TUI/bin/manage-cli.js monitoring status`.

`monitor-host` submits once and polls the read-only status route. Ctrl+C exits the display. Check the server session separately for its final outcome.

The manual covers the optional per-user installer, interactive mode, host ranges, drains and reboots, storage scope, reports, TLS and troubleshooting. See the [operator manual](../docs/OVERVIEW.md) for change review and recovery.

## Reading monitoring status

`manage monitoring status` shows the availability interval in minutes, the last unavailable count and the active maintenance sessions. Use `manage monitoring status --format json` for the full response, including `availabilityMonitor.interval` in milliseconds and recent history. This command only reads state.
