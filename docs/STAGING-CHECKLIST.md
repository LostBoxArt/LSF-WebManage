# Staging checklist

Use this checklist on a disposable staging installation before rolling out a new version. Run the [verification commands](DEVELOPMENT.md#verification) first. For each applicable check record the commit, environment, operator, expected result, observation and evidence. Mark unconfigured integrations **not tested**. A successful build alone does not certify controller, scheduler or appliance behavior.

## Checks

| Area | Exercise | Pass condition |
| --- | --- | --- |
| Installation | Start as the service user with protected directories. Check liveness, readiness and startup with a missing secret. | Health reports the expected version. Healthy installation is ready. Missing secret prevents startup. |
| Login | Try a wrong password, a local user, allowed and disallowed groups, reload and sign out. | Exact group policy, session persistence and denial after logout. |
| LSF only | Start with the [default feature settings](FEATURES.md), sign in and inspect a host. | No storage or hardware tabs, asset panel, infrastructure requests or reboot controls. |
| Shell | Use navigation, command menu, refresh, keyboard focus, escape and theme controls. | Visible feedback, clear focus and no duplicate submissions. |
| Overview | Compare counts and drill-down lists with LSF. Disconnect a telemetry provider. | Free means open with zero running jobs. A failed source retains a labeled stale result or shows unavailable. Other sources refresh. The full refresh time stays unchanged. |
| Hosts | Search, sort, change filters, select two rows, focus a third and cancel review. | Confirmed scope matches intended rows. Cancellation issues no command. |
| Host actions | Close and reopen an approved host. Test a partial batch failure with fixtures. | Scheduler status and audit results match each target. |
| Requeue | Use disposable running and suspended jobs. | Only reviewed jobs move. Check failures and the destination queue. |
| Monitoring | Drain with reboot off. Restart while waiting. Compare RUN with NJOBS. | One restored session. Only a matching `closed_Adm` host with valid zero RUN completes. The host stays closed. |
| Session identity | Submit aliases in a controlled fixture, replace the drain and cancel from the old view. | One session per host. Old ID returns 409. Restored conflicting aliases move to failed history. |
| Tower | Test failure, missed and delayed callbacks, a mismatched job, a failed controller read, restart during the delay and reopen disabled. | Only a successful read of the recorded job authorizes the requested reopen. Verify LSF afterward. No duplicate reboot. |
| GPFS | Refresh, select a single node, cancel a change and test an approved event resolution. | Target list and resulting health match the CLI. All-node changes require deliberate scope. |
| Reports | Sample, generate, compare weekly and monthly boundaries, export users and hosts. | No duplicate rows from refresh. CSV opens with expected headings and safe cells. |
| Hardware and Inventory | Test a managed node, an unmanaged physical node, missing Inventory and a vendor failure. | Health, missing data and timestamps are distinct. Links resolve to the selected asset. |
| Power | Compare cached fleet and single refresh, then disable one vendor. | No unrelated devices or stale readings labeled fresh. Unknown watts remain null. |
| Notifications | Trigger an authorized change and a controlled receiver failure. | Check actual delivery, history and logged failure independently. |
| Zabbix | Follow the [webhook setup](ZABBIX-WEBHOOK.md). | Correct sender policy, single drain, rejected revoked key. |
| Terminal | Compare CLI and web results. Interrupt a status watch. | One submission, token required, no loss of server-side tracking. |
| Data and layout | Exercise empty data, stale responses, narrow desktop widths, both themes, long reasons and keyboard-only dialogs. | No obscured confirmation or stale selection. A failed refresh cannot silently widen scope. |
| Deployment | Rehearse backup and [rollback](INSTALLATION.md#upgrade-and-rollback). | One backend and reconciled sessions, jobs and pending reopens. |

## Record

| Commit and target | Check | Expected | Observed | Evidence | Result |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Do not roll out with incorrect target scope, failed authentication boundaries, repeated mutations, lost maintenance state or inability to roll back. Recheck affected flows after a fix. Keep real cluster evidence out of public issues.
