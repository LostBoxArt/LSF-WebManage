# Power collection and API

## Configure collection

The Python collector writes watts to CSV. CPU utilization comes from other telemetry. A scheduled fleet run gets membership from `LSF_WEBMANAGE_URL/api/check-hosts` with the privileged `TUI_CLIENT_TOKEN`. Use a trusted loopback origin or HTTPS and a random token of at least 32 characters. Vendor devices outside that host list are excluded. A targeted refresh uses the requested host directly.

Set credentials in the protected service environment. Enable at least one supported manager. Configure only the managers you use. Managers without a complete base URL, username and password are skipped. With no managers configured and the bundled generator, the API can [serve existing files](FEATURES.md#read-files-without-appliance-access). Check that names from each appliance normalize to the same unique short name as LSF.

| Setting | Use |
| --- | --- |
| `HPE_BASE`, `HPE_USER`, `HPE_PASS` | OneView, with `HPE_API_VERSION` defaulting to 8400. |
| `DELL_BASE`, `DELL_USER`, `DELL_PASS` | OpenManage Enterprise per-device power. |
| `DELL_POWER_REPORT_ID` | Optional positive numeric OME report definition for fleet fallback. Leave unset unless the report rows have hostname, average watts and sortable date at zero-based positions 0, 6 and 31. The account needs permission to run that report. |
| `LXCA_BASE`, `LXCA_USER`, `LXCA_PASS` | XClarity Administrator. |
| `POWER_REPORT_ENABLED` | Enable the API and allow scheduled generation. Off by default. |
| `POWER_REPORT_DIR` | Writable private directory. Default `./data/power-reports`. The [service example](INSTALLATION.md#prepare-the-checkout) uses `/var/lib/lsf-webmanage/power-reports`. |
| `POWER_REPORT_GENERATOR_SCRIPT` | Defaults to `scripts/all_vendor_power_cpu_report.py` under the working directory. |
| `POWER_REPORT_SCHEDULE_ENABLED` | Off by default. When true, run on startup and periodically. |
| `POWER_REPORT_SCHEDULE_INTERVAL_MS` | Default 900000. Minimum valid interval 60000. |
| `POWER_REPORT_GENERATOR_TIMEOUT_MS` | Default 300000. Allow for vendor timeouts and proxy deadlines. |

For scheduled generation set `POWER_REPORT_ENABLED=true` and `POWER_REPORT_SCHEDULE_ENABLED=true` and restart. Verify the first snapshot before configuring consumers. To run manually as the service account with those variables already exported:

```bash
python3 scripts/all_vendor_power_cpu_report.py --out-dir "$POWER_REPORT_DIR"
python3 scripts/all_vendor_power_cpu_report.py --out-dir "$POWER_REPORT_DIR" --host node001
```

The HPE and Dell power queries request up to 500 devices on the initial listing. Check inventory coverage for larger installations. A missing reading is unknown, even when the request succeeds.

## Snapshot contract

Fleet files use `all_vendor_power_cpu_report_YYYYMMDD_HHMMSS.csv`. Targeted files use `all_vendor_power_cpu_report_host_node001_YYYYMMDD_HHMMSS.csv`. The timestamp is UTC. Use plain names and decimal watts without embedded commas.

```csv
host,power_w
node001,315.5
node002,
```

The reader lowercases the first DNS label and removes `BMC_HOST_SUFFIX` (default `-ilo`). For duplicate normalized names the last CSV row wins. Blank or nonnumeric readings become JSON `null`. Retain enough snapshots for diagnostics and rotate older files outside the service.

## Read and refresh

Use a session as in the [API manual](API-REFERENCE.md#login-and-probes), a trusted TUI token, or an enabled Zabbix key. The key takes precedence when present and is subject to rate limiting. It also grants monitoring actions.

```bash
curl -fsS -b "$jar" "$base/api/power-usage" | jq '{generated_at,count}'
curl -fsS -b "$jar" "$base/api/power-usage/node001"
curl -fsS -b "$jar" -X POST "$base/api/power-usage/node001/refresh"
```

GET reads the newest fleet file. A host GET includes `refreshed:false`. POST runs a targeted collection and returns its own row. It does not replace the fleet file. Example POST response, with the private directory abbreviated:

```json
{"success":true,"generated_at":"20260115_090000","source_file":"data/power-reports/all_vendor_power_cpu_report_host_node001_20260115_090000.csv","refreshed":true,"hostname":"node001","power_w":315.5}
```

Verify timestamp, hostname and value. `refreshed:true` means the collector finished. A missing sensor can still yield `null`. A 404 means no report or no matching row. For a 500, inspect `detailed.log` for collector failures, conflicting refresh scope, bad headers or directory permissions. Concurrent requests for the same scope share a collector. Wait for an active fleet run to finish before refreshing an individual node.

## Acceptance check

Compare two known devices with their management interfaces. Confirm domain and suffix normalization, a missing host response, and a missing measurement. Confirm a second scheduled file appears, targeted refresh leaves fleet history intact, and an unauthenticated read returns 401.
