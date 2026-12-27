# Choose your integrations

## LSF only

Follow the [quickstart](../README.md#quickstart). Keep the optional settings in `.env.example` at their defaults. Sign in and check **Overview**, **Hosts**, **Monitoring** and **Reports**. You can inspect queues, manage hosts, watch jobs drain and generate usage reports with LSF alone. A completed drain leaves the host closed until an operator reopens it.

No Inventory service, management appliance, Python collector, SSH access to GPU nodes, storage sudo rule or TUI token is needed for this setup. A working LSF client and the appropriate LSF permissions are required for cluster operations. Check `/api/health/ready` separately from login.

## Add one feature at a time

Edit existing entries in the protected server `.env`, restart the backend and reload the browser. These settings do not require a frontend rebuild. The authenticated `GET /api/features` endpoint reports switches. A true value does not confirm connectivity.

| To use | Set | What to configure |
| --- | --- | --- |
| Asset details on hosts | `INVENTORY_ENABLED=true` | [Inventory URL and read-only token](INVENTORY.md), both required. Works without hardware reports. |
| Hardware health | `HW_STATE_ENABLED=true` | [Hardware snapshots](HW-STATE.md), generated locally or supplied as files. |
| Power API | `POWER_REPORT_ENABLED=true` | [Power CSV files](POWER.md). Independent of HW State. |
| GPFS tab and commands | `GPFS_ENABLED=true` | [Spectrum Scale utilities and sudo](BASH-INTEGRATION.md). Overview queries health when enabled. |
| Live GPU status | `GPU_ENABLED=true` | [GPU query](LSF-INTEGRATION.md) via SSH and `nvidia-smi`. Only queried on demand. |
| Automatic reboot after drain | `TOWER_ENABLED=true` | [Tower workflow](MONITORING.md#tower-workflow) with launch and job read access. Manual drains work without Tower. |
| Infrastructure signals | `GRAFANA_INFRA_ENABLED=true` | [Grafana credentials and mappings](ADAPTING.md). This dashboard can display storage metrics without granting GPFS command access. |
| Notifications | `EMAIL_ENABLED=true` or `WEBHOOK_ENABLED=true` | [Configure either channel or both](NOTIFICATIONS.md). |
| External monitoring | `ZABBIX_ENABLED=true` | [Zabbix API keys and source policy](ZABBIX-QUICK-START.md). Set `reboot` explicitly on alerts. |

## Hardware health with one vendor

For a Dell-only fleet, set the following entries. Replace the example origin, supply `DELL_USER` and `DELL_PASS` through the protected service environment and give the service account a writable snapshot directory. Set a random `TUI_CLIENT_TOKEN` of at least 32 characters for the local fleet lookup. It grants administrator access. Keep `LSF_WEBMANAGE_URL` on trusted loopback or HTTPS.

```dotenv
HW_STATE_ENABLED=true
HW_STATE_SCHEDULE_ENABLED=true
HW_STATE_REPORT_DIR=./data/hw-state
LSF_WEBMANAGE_URL=http://127.0.0.1:3001
DELL_BASE=https://ome.example.org
INVENTORY_ENABLED=false
POWER_REPORT_ENABLED=false
```

Open **HW State** and verify the snapshot time and host count. Without Inventory, a host must appear in both LSF and a selected manager to appear in the hardware snapshot. Hosts outside that intersection still appear in the LSF workspace.

Both bundled collectors select managers by complete credential sets. Supply `BASE`, `USER` and `PASS` with the same prefix, such as `HPE_BASE`, `HPE_USER` and `HPE_PASS`. Use `HPE` for OneView, `DELL` for OpenManage Enterprise and `LXCA` for XClarity. Leave the base URL blank for each manager you want to skip. Check that the intended vendor appears in the snapshot. Incomplete sets are skipped.

For power alone, enable `POWER_REPORT_ENABLED` and `POWER_REPORT_SCHEDULE_ENABLED`, set `POWER_REPORT_DIR` and leave both HW State switches off. Fleet collection uses the same membership and credential settings. Power collection does not query Inventory.

## Read files without appliance access

Enable the desired report, set its report directory and leave the schedule off. Leave all vendor base URLs blank and keep the bundled generator path. Supply correctly named [hardware JSON](HW-STATE.md) or [power CSV](POWER.md) files from a trusted producer. Publish complete files by atomic rename. The server reads the cache, hides hardware refresh and rejects refresh requests with HTTP 503. No local Python collector runs.

A custom generator path enables local refresh for that report even without vendor credentials. Review its network access and input requirements before enabling a schedule. Running scripts directly bypasses the server switches.

## Upgrading from 0.0.7-alpha.2

Review existing `.env` files before switching to this revision. Explicitly enable `GPFS_ENABLED`, `GPU_ENABLED` and `POWER_REPORT_ENABLED` for the operations you use. A power schedule alone no longer enables collection. Set `INVENTORY_ENABLED=true` if you want asset enrichment. Verify the Tower setting and alert payloads before enabling Zabbix maintenance. Check active reboot sessions before disabling Tower.

## Upgrading from 0.0.7-alpha.3

Old variable names keep working, but prefer the new ones in `.env`: `LOCAL_ADMIN_USERNAME`, `LOCAL_ADMIN_PASSWORD_HASH`, `LSF_WEBMANAGE_URL` (was `MANAGE_BASE`) and, for the terminal client, `LSF_WEBMANAGE_CONFIG`. For reboot through AWX or classic Tower, set `TOWER_API_PREFIX=/api/v2`.

## Upgrading to 0.0.7-alpha.6

LSF-only deployments need no new settings. If Tower is enabled, verify that the service token can read a previously launched workflow under the configured API prefix. The job ID must match the launch result. A callback alone cannot authorize a reopen.

Review scripts that start or cancel drains. Supply JSON booleans for automation choices and pass the displayed session ID when cancelling. Check the [API response rules](API-REFERENCE.md#monitoring-and-logs) and [Zabbix conflict handling](ZABBIX.md#requests-and-outcomes) before enabling retries.
