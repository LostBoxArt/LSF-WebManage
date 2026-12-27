# Troubleshooting

Start with the affected timestamp, component, last successful operation and application version. For changes, check LSF and Tower before retrying. Run diagnostics as the service user with the same PATH, working directory and environment as the service.

## Startup and authentication

```bash
systemctl status lsf-webmanage.service --no-pager
journalctl -u lsf-webmanage.service -n 80 --no-pager
curl -sS http://127.0.0.1:3001/api/health
curl -sS http://127.0.0.1:3001/api/health/ready
```

| Symptom | Check and recovery |
| --- | --- |
| Startup rejects the secret | Set one random `SESSION_SECRET` of at least 32 characters. Verify the environment file path and restart. |
| Native module fails to load | Check Node version and architecture. Run `npm ci` on the target OS in a separate release directory. For source builds install Python, make and a C++ toolchain. |
| Database locked or read-only | Check the SQLite directory and sidecars, ownership, free space and duplicate services. Use local storage. Stop writers and back up the directory before moving it. |
| Liveness works but readiness fails | Inspect `checks.logsDir` and `checks.lsf`. Confirm access and `bhosts -w -noheader` output. Wait ten seconds before retesting. |
| Local admin denied | Confirm configured name and rerun `npm run setup-admin` securely in the correct checkout. Restart. A reserved local name cannot fall through to PAM. |
| System login denied | Verify `getent passwd operator`, `id -Gn operator` and exact `ADMIN_GROUP` membership. Check PAM logs and whether the unprivileged service can use `su`. |
| Login succeeds then expires | Check HTTPS, forwarded protocol, trusted hop count, cookie domain, stable signing secret and writable SQLite. An origin mismatch on POST can return 403. |
| Login throttled | Wait for the 15-minute window and check forwarding. Shared proxy IPs can group multiple operators together. |

## Scheduler and automation

- **Stale dashboard** — check the last full refresh and compare the affected source with the scheduler. Stale data comes from an earlier successful response. Unavailable means that source has no usable response. Retry GPFS separately.
- **Cancellation conflict** — reload the session and compare its ID. An older view may refer to an ended or replaced drain. Recheck the automation plan before cancelling.
- **Duplicate saved aliases** — check failed history and any submitted workflows. Verify the scheduler name and submit only one plan after resolving the conflict.
- **Empty host or queue view** — run the [LSF probes](LSF-INTEGRATION.md). Check client JSON support, permissions, locale and active cluster. Compare a direct query with the [API](API-REFERENCE.md) response.
- **Missing GPU data** — test noninteractive SSH and `nvidia-smi` on a listed GPU node. Inspect host keys, DNS, driver availability and timeout errors.
- **Stalled drain** — check remaining running jobs and last successful poll. Confirm a numeric RUN counter. Suspended work is separate. See [recovery](MONITORING.md#recovery).
- **No reopen** — check requested flags, workflow ID and read permission, controller TLS trust, final status, DNS suffix, pending reopen time and `badmin` permissions. Check the callback token only for callback delivery. Wait for LSF initialization. Never resubmit a reboot solely because a browser request timed out.
- **Storage timeout** — compare `sudo -n` permissions, binary paths and node scope with [shell integration](BASH-INTEGRATION.md). Inspect current state before retrying.
- **Terminal 401** — verify the exact endpoint and shared token. Restart the server after rotation. Use a trusted CA, and check for proxy redirects.

## Data freshness and delivery

| Symptom | Diagnostic |
| --- | --- |
| Report 404 | Check samples, selected ISO week or month and generated report directory. Generate current reports after sampling. |
| Unknown group | Compare the user's primary group with `LAB_GROUP_SUFFIX`. Refresh the lab cache after directory changes. |
| Grafana shows no values | Check URL, organization, datasource visibility, Zabbix host filter, groups and item names. Inspect the summary's errors and timestamp. |
| Missing hardware | Inspect vendor errors, collection time, normalized names and Inventory classification. Check `LSF_WEBMANAGE_URL` and the TUI credential. |
| Missing power | Distinguish absent report, absent row and null watts. Review the [collector contract](POWER.md). |
| Missing notifications | Verify actual recipient routing, relay auth and TLS, then [delivery history](NOTIFICATIONS.md). |
| Live logs lag | Check proxy buffering, read timeout and log file existence. Reconnect after rotation. |
| High load | Check for multiple backend processes, frequent refreshes, slow SSH and overlapping external collectors. Compare request timings with snapshot timestamps. |

## Reporting a problem

Include a minimal synthetic example, version, HTTP status and expected behavior. Remove credentials, cookies, names, IPs, internal URLs, serials and private job data from logs and screenshots. Follow the [security policy](../SECURITY.md) for sensitive issues.
