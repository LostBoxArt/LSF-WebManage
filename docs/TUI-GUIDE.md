# Terminal client manual

## Read monitoring state

```bash
manage monitoring status
manage monitoring status --format json
```

The text summary shows the availability interval in minutes, unavailable host count and maintenance sessions. JSON contains the full API response. Its `availabilityMonitor.interval` is milliseconds. The history can contain operator names and reasons, so keep it in the admin channel.

## Install and connect

From the checkout root with Node and npm installed:

```bash
npm ci --prefix TUI
node TUI/bin/manage-cli.js --help
bash TUI/install.sh
export PATH="$HOME/.local/bin:$PATH"
manage --version
```

The installer links the current checkout at `~/.local/bin/manage`. Pass a bin directory as the sole argument for a different location. It refuses to replace an existing command. Keep the checkout in place. Remove only the symlink to uninstall. Running `node TUI/bin/manage-cli.js` directly is equivalent.

Set a random `TUI_CLIENT_TOKEN` of at least 32 characters on the server and restart it. On the client, `export TUI_CLIENT_TOKEN=<value>` or set `clientToken` in a 0600 config file. The shared token grants local administrator access including key management. Requests are attributed to `tui`. The `--user` prompt does not verify a personal identity. Use individual browser accounts when identity matters.

The default endpoint is `http://localhost:3001/api/execute`. For remote access, store a file such as `~/.lsf-webmanage.json` with mode 0600:

```json
{
  "apiEndpoint": "https://manage.example.org/api/execute",
  "rejectUnauthorized": true,
  "debug": false,
  "format": "text"
}
```

For a private CA, add `certificatePath` pointing at its PEM file. Use the final endpoint without redirects. The client loads `~/.lsf-webmanage.json` and then overlays the first file found among `--config`, `$LSF_WEBMANAGE_CONFIG`, `/etc/lsf-webmanage/config.json` and `TUI/config.json`. An environment token overrides `clientToken` in a file. Never commit client configuration.

## Read-only commands

The server [feature settings](FEATURES.md) also apply to the terminal client. Skip `check-gpu` unless `GPU_ENABLED=true` and `gpfs` unless `GPFS_ENABLED=true`. Omit `--reboot` unless Tower is enabled and the service can launch workflows and read their status.

```bash
manage monitoring status
manage check-hosts
manage check-host node001
manage list-closed --sort jobs
manage check-availability
manage check-jobs
manage check-jobs alice
manage check-gpu
manage gpfs show_health --nodes node001,node002
manage reports list
manage reports weekly 2026-W03
manage reports monthly 2026-01
```

Run `manage` or `manage interactive` for guided prompts. For scripts, inspect `manage <command> --help` and pass `--format json` after the command name where supported, for example `manage list-closed --format json`. Some commands print progress and human-readable summaries alongside results. For machine parsing use the [HTTP API](API-REFERENCE.md). Inspect individual outcomes even after a successful request.

## Changes during maintenance

Choose **one** operation at a time. The examples are independent.

| Task | Example |
| --- | --- |
| Close a host | `manage close-hosts node001 --user operator --reason "Cooling inspection"` |
| Start a tracked drain | `manage monitor-host node001 node002 --user operator --reason "Scheduled work" --no-auto-refresh` |
| Reboot after drain, keep closed | `manage monitor-host node001 --user operator --reason "Firmware" --reboot --no-open-after-reboot` |
| Reopen after verification | `manage open-hosts node001 --user operator` |
| Stop availability scans | `manage monitoring stop` |
| Start availability scans | `manage monitoring start --interval 15` |
| Generate current reports | `manage reports generate` |

Open and close accept comma-separated names or a quoted range such as `'node[001-003]'`. Monitor takes space-separated names. Without `--no-auto-refresh` the client submits the drain once, then reads status every five seconds by default. `--interval` on monitor-host is in seconds with a five-second minimum. Ctrl+C ends the display only. The display accepts a matching scheduler short name or fully qualified name. Use qualified names if a short name is ambiguous. A repeat request can replace an active drain only with matching automation choices. A reboot or pending reopen cannot be replaced. Check the [maintenance guide](MONITORING.md) before retrying.

For Spectrum Scale, `manage gpfs show_health` defaults to all nodes. Changes require an explicit scope. Use `manage gpfs resolve_event --event EVENT_NAME --nodes node001` only after correcting the underlying cause. `manage gpfs start_gpfs --nodes node001` requests startup. Check the result before repeating any operation.

## Diagnose a failed command

Check the endpoint and server health, then confirm token length and server restart, CA trust and the remote service account's permissions. If the request timed out, inspect state before retrying. Set `debug:true` temporarily in the client config for more detail. Treat `~/.lsf-webmanage.log` and terminal output as private.
