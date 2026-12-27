# Monitoring and reboot automation

## Three independent loops

| Loop | Trigger and timing | State |
| --- | --- | --- |
| Availability | Startup and every five minutes by default. Compares `unavail` sets and reports changes. | `DATA_DIR/availability-state.json` |
| Maintenance | Immediate startup check and one shared loop every 60 seconds for tracked hosts. | `monitoring-state.json` and `monitoring-history.json` under `DATA_DIR` |
| Usage | Job and host sampling every 15 minutes. | `DATA_DIR/reports` and `DATA_DIR/host-usage` |

[Hardware health](HW-STATE.md) and [power](POWER.md) use independent opt-in schedulers. The browser refresh control only refreshes displayed data.

## Availability

Use `GET /api/host-monitoring` to check `availabilityMonitor.active`, `interval` in milliseconds and the previous unavailable list. To change the cadence, stop the availability service then start with `{"interval":15}` in minutes. Values below one minute fall back to the five-minute default and values above one day are capped. An already active monitor ignores another start. Restarting the backend starts the default loop. A successful empty scan should show no host rows. Confirm unexpected recoveries with LSF.

## Maintenance

From **Hosts**, select the intended hosts, choose monitoring, specify a reason and review reboot and reopen choices. The [API](API-REFERENCE.md#hosts-and-commands) supplies the same structured action. The service closes each host unless already closed and records its session. Verify the close in LSF. Open the host in **Monitoring** to inspect jobs.

| Condition | Behavior and operator action |
| --- | --- |
| `active` with `RUN > 0` | Wait. Identify remaining jobs with `bjobs -u all -m node001 -r`. |
| Missing, ambiguous or invalid `RUN` | Check the LSF response. A failed lookup cannot establish an empty host. |
| `closed_Adm` and `RUN = 0`, no reboot | Session completes. The host stays closed for manual work. |
| `closed_Adm` and `RUN = 0`, reboot requested | Submit Tower workflow. Inspect job ID and `rebooting` state. |
| Successful reboot | If reopen is enabled, allow the fixed six-minute initialization delay and the next loop. Otherwise verify the host remains closed. |
| Failed, cancelled or timed out | Inspect both scheduler and automation before taking further action. |

`NJOBS` includes jobs that may be suspended. The automation uses only `RUN`. Completion requires a single matching host with a valid zero counter and `closed_Adm`. Check suspended work and non-LSF processes before choosing automatic reboot. `MONITORING_TIMEOUT_MS` defaults to 1209600000 (14 days).

LSF supplies the scheduler name for the maintenance session. Case variants and short names resolve to a matching qualified name. If a short name matches multiple sessions, use the fully qualified name. Separate fully qualified names in different domains remain distinct. At startup, conflicting saved aliases move to failed history before a drain or reopen can run. Verify any previously submitted controller jobs manually.

A repeat request may restart an active drain only with the same reboot choice and, when rebooting, the same reopen choice. A reboot or pending reopen cannot be replaced. To change the plan, check LSF and Tower, cancel the original tracking session and submit the new plan explicitly. Cancelling tracking cannot undo a command already sent to LSF or Tower.

## Tower workflow

1. Create a workflow that accepts `target_host` and `callback_url` as launch variables. Limit its credentials and inventory to intended compute nodes. Use the controller HTTPS origin for `TOWER_BASE_URL` and the workflow ID for `TOWER_WORKFLOW_TEMPLATE_ID`.
2. Set `TOWER_ENABLED=true`, a controller bearer `TOWER_TOKEN` and a separate random `TOWER_CALLBACK_TOKEN`. Supply the latter to the workflow through its credential store. `TOWER_CALLBACK_URL` defaults to `SERVER_BASE_URL` plus `/api/health/tower/callback`. Set `CLUSTER_HOST_DOMAIN` if short names need a suffix.
3. The service posts to `<prefix>/workflow_job_templates/<id>/launch/` and reads `<prefix>/workflow_jobs/<job-id>/`. The prefix `TOWER_API_PREFIX` defaults to `/api/controller/v2` (Ansible Automation Platform 2.4+). Set `/api/v2` for AWX or classic Tower. Permit launch and read access to both. The launch body contains `extra_vars.target_host` and `extra_vars.callback_url`.
4. Send the final result as JSON to the callback URL with `X-Callback-Token`. Use a real JSON boolean for each flag. For a failed run set `failed:true` and `rebooted:false`. Keep credentials out of the body and logs.

```json
{"host":"node001.example.org","tower_JOBID":123,"changed":true,"rebooted":true,"failed":false,"elapsed":83}
```

The job ID may be sent as `tower_JOBID`, `workflow_job` or `id`. The service strips a matching configured domain from callback hosts. Keep the spelling consistent with the stored host. A disabled integration returns 503 and bad callback credentials return 401. An HTTP acknowledgement alone does not establish that LSF reopened the node. Confirm session status and the actual host state.

The callback records receipt for a matching workflow ID. Only a successful controller lookup for the workflow recorded at launch can authorize reopening. The service checks again when the delay expires, including after a restart. If the controller is unavailable or returns a different job ID, the host stays closed. Check the workflow manually if its ID is missing. After reopening, the service checks LSF up to three times. Only `ok`, `closed_Full` or `closed_Busy` confirms that the administrative closure cleared. An unverified reopen is recorded as failed.

## Recovery

Pass the displayed session's `id` as `sessionId` together with `hostname`. A missing or replaced session returns HTTP 409 and leaves the current session untouched. Refresh before deciding whether to cancel it. Older clients can still send only `hostname`, which targets the current session.

- **Session appears stuck** — compare `lastCheckTime` with server time, read `LOG_DIR/detailed.log` and test `bhosts` as the service account. Compare the job ID in Tower before retrying.
- **Wrong host or intent** — stop the local session with `POST /api/stop-host-monitoring` and `{"hostname":"node001"}`. Check for outstanding automation in Tower. Manually verify scheduling state before opening or starting a replacement.
- **Restart** — keep a single backend on the same private state directory. Compare restored sessions and pending reopens with current LSF and Tower state. Preserve a copy of damaged state before repair.
- **No alert** — verify [delivery](NOTIFICATIONS.md) independently. Use history and `manage.log` to establish the actual outcome.

For staging acceptance, start with a manual drain, restart the backend during the wait and verify a single completion. Then test a controlled reboot with reopen disabled, followed by a separate reopen-enabled run. Include a failed workflow and a missing callback.
