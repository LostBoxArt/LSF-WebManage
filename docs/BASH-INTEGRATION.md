# Shell and Spectrum Scale integration

Start the backend from the project root. It resolves `bash/` from the working directory. The server uses the service account's environment, so check PATH, locale, executable modes and LSF configuration under that account.

## Compatibility commands

| API command | Server path |
| --- | --- |
| `check_host_status node001` or `check_host node001` | `bash/check.sh --status node001` reads `bhosts -l`. |
| `check_closed_hosts --sort jobs` | `bash/check.sh --closed --sort jobs` gets administrator closures from `bhosts -w -noheader` and looks up each reason. Default sort is name. |
| `check_jobs -u all` | `bjobs` and awk summarize running and pending counts per user. |
| `check_unavailable_hosts` | Filter `bhosts -w -noheader` for `unavail`. Treat the empty-result sentence as zero rows. |

The closed-host parser expects `Host: node001, Status: closed_Adm, Running Jobs: 2, Reason: Maintenance`. A heading, count or empty message is not a host. Preserve the English output layout and check the long-format columns against your LSF version. Maintenance relies on the JSON `RUN` field separately.

[check.sh](../bash/check.sh) supports only status and closed-host queries. [log_utils.sh](../bash/log_utils.sh) is a standalone logging helper. The backend writes its own audit log. Host mutations and drains use [structured commands](API-REFERENCE.md#hosts-and-commands).

## GPFS scope and privileges

Set `GPFS_BIN_DIR` to the directory containing `mmhealth` and `mmstartup`. Install GNU `timeout` and authorize only the required noninteractive `sudo -n` commands for the service account. Validate the effective rules with `sudo -l` as that account.

| API command | Operation |
| --- | --- |
| `manage_gpfs show_health node001,node002` | `mmhealth node show -N node001,node002` |
| `manage_gpfs resolve_event EVENT_NAME node001` | `mmhealth event resolve EVENT_NAME -N node001` |
| `manage_gpfs start_gpfs node001` | `mmstartup -N node001` |

Use `all` deliberately for the entire cluster. Test a scoped health query before changing state. Event resolution acknowledges a condition after remediation. Startup requests service startup. Neither is a generic restart. Commands have a 30-second timeout and a five-second kill grace. After a timeout, inspect actual state before retrying.

## Diagnostics

```bash
bash -n bash/check.sh
bash/check.sh --status node001
bash/check.sh --closed --sort jobs
sudo -n /usr/lpp/mmfs/bin/mmhealth node show -N node001
```

If direct queries succeed but the UI fails, compare systemd PATH and cwd, command ownership, configured paths and the backend detailed log. Use [shell tests](../tests/server/shell.test.js) before changing any mapping.
