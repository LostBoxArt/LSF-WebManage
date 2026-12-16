# LSF-WebManage terminal client

Run from the repository root:

```bash
npm ci --prefix TUI
node TUI/bin/manage-cli.js --help
```

The client uses a privileged shared token. Configure the endpoint and `TUI_CLIENT_TOKEN` using the [terminal manual](../docs/TUI-GUIDE.md) before running `node TUI/bin/manage-cli.js monitoring status`.

The manual covers the optional per-user installer, interactive mode, host ranges, drains and reboots, storage scope, reports, TLS and troubleshooting. See the [operator manual](../docs/OVERVIEW.md) for change review and recovery.
