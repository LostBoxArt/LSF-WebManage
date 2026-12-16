# Operations console release review

Use this checklist on a disposable staging installation before a rollout. For each applicable check record the commit, environment, operator, expected result, observation and evidence. Mark unconfigured integrations **not tested**. A successful build alone does not certify controller, scheduler or appliance behavior.

## Local release checks

- [ ] From a fresh checkout run the [verification commands](DEVELOPMENT.md#verification). Confirm both lockfiles install, audit thresholds pass, and the CLI loads.
- [ ] Inspect `git status --short`, `git diff --check` and the intended archive file list. Inspect titles, tags, author metadata, screenshots and image metadata as well as source. Exclude credentials, site details, state, logs, exports, private certificates and generated bundles.
- [ ] Run a redacted secret scan of all reachable history and the extracted candidate. Investigate every match. Do not publish credentials in reports. Review the repository description, release notes and branch/tag destinations.
- [ ] Confirm the new version, changelog, license, notices, support path and [manual index](README.md). Use a fresh version tag for a different commit.

## Staging checks

| Area | Exercise | Pass condition |
| --- | --- | --- |
| Installation | Start as the service user with protected directories. Check liveness, readiness and startup with a missing secret. | Healthy installation is ready. Missing secret prevents startup. |
| Login | Try a wrong password, a local user, allowed and disallowed groups, reload and sign out. | Exact group policy, session persistence and denial after logout. |
| LSF only | Start with the [default feature settings](FEATURES.md), sign in and inspect a host. | No storage or hardware tabs, asset panel, infrastructure requests or reboot controls. |
| Shell | Use navigation, command menu, refresh, keyboard focus, escape and theme controls. | Visible feedback, clear focus and no duplicate submissions. |
| Overview | Compare counts and drill-down lists with LSF. Disconnect a telemetry provider. | Free means open with zero running jobs. Missing telemetry remains visible as unavailable. |
| Hosts | Search, sort, change filters, select two rows, focus a third and cancel review. | Confirmed scope matches intended rows. Cancellation issues no command. |
| Host actions | Close and reopen an approved host. Test a partial batch failure with fixtures. | Scheduler status and audit results match each target. |
| Requeue | Use disposable running and suspended jobs. | Only reviewed jobs move. Check failures and the destination queue. |
| Monitoring | Drain with reboot off. Restart while waiting. Compare RUN with NJOBS. | One restored session. A valid zero RUN completes the drain and leaves the host closed. |
| Tower | Test failure, successful callback, missed callback and reopen disabled. | Job identity and final state agree with Tower. No duplicate reboot. |
| GPFS | Refresh, select a single node, cancel a change and test an approved event resolution. | Target list and resulting health match the CLI. All-node changes require deliberate scope. |
| Reports | Sample, generate, compare weekly and monthly boundaries, export users and hosts. | No duplicate rows from refresh. CSV opens with expected headings and safe cells. |
| Hardware and Inventory | Test a managed node, an unmanaged physical node, missing Inventory and a vendor failure. | Health, missing data and timestamps are distinct. Links resolve to the selected asset. |
| Power | Compare cached fleet and single refresh, then disable one vendor. | No unrelated devices or stale readings labeled fresh. Unknown watts remain null. |
| Notifications | Trigger an authorized change and a controlled receiver failure. | Check actual delivery, history and logged failure independently. |
| Zabbix | Follow the [handoff](ZABBIX-HANDOFF.md). | Correct sender policy, single drain, rejected revoked key. |
| Terminal | Compare CLI and web results. Interrupt a status watch. | One submission, token required, no loss of server-side tracking. |
| Data and layout | Exercise empty data, stale responses, narrow desktop widths, both themes, long reasons and keyboard-only dialogs. | No obscured confirmation or stale selection. A failed refresh cannot silently widen scope. |
| Deployment | Rehearse backup and [rollback](INSTALLATION.md#upgrade-and-rollback). | One backend and reconciled sessions, jobs and pending reopens. |

## Decision record

| Commit and target | Check | Expected | Observed | Evidence | Owner and disposition |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Block deployment for incorrect target scope, failed authentication boundaries, repeated mutations, lost maintenance state or inability to roll back. Recheck affected flows after a fix. Keep real cluster evidence outside the public repository.
