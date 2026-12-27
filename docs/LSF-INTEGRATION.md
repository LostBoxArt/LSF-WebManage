# IBM Spectrum LSF integration

Use an LSF client that supports JSON output with selectable fields. The service executes commands under its own OS identity. Configure that account with read visibility for all relevant hosts, jobs and queues. Grant administration rights only for intended actions. No LSF controller changes are required by the client code.

## Verify as the service account

```bash
command -v bhosts bjobs bqueues badmin brequeue
bhosts -w
bhosts -o "HOST_NAME STATUS RUN MAX NJOBS" -json node001
bhosts -l node001
bjobs -u all -m node001 -r -o "jobid user stat queue exec_host" -json
bjobs -u all -m node001 -s
bqueues -w
bhosts -w -gpu
```

Use a known staging host. Compare `RECORDS` from the JSON commands with text output. Query wrappers in [lsfCommands.js](../src/server/utils/lsfCommands.js) normalize counters for host detail, job usage and queue pressure. Some client versions print an empty-job diagnostic. Check the exit status and stderr before treating a failed query as idle.

## State interpretation

| LSF signal | Meaning for operators |
| --- | --- |
| `ok` or `open` | Accepting jobs subject to resource and queue policy. Free requires zero running jobs. |
| `closed_Adm` | Administrative closure. Inspect the reason, operator and maintenance state before reopening. |
| `closed_Busy` or `closed_Full` | Scheduling thresholds or capacity. Check load and slots before intervening. |
| `closed_LIM`, `unavail` or `unreach` | Inspect scheduler and host connectivity, then confirm the exact status in LSF. |
| `RUN` | Running count used for maintenance. Completion requires a valid zero on one matching `closed_Adm` host. |
| `NJOBS` | Includes work outside the running count. Suspended jobs need separate review. |
| `MAX` | Configured slot capacity. A utilization ratio is meaningful only with a positive capacity. |

For a drain, the single-host `bhosts` query above must return exactly one matching `RECORDS` entry. The service accepts a nonnegative integer or a string of decimal digits for `RUN`. Missing counters, ambiguous results and a change away from administrative closure cannot trigger a reboot. For fleet and queue queries, a missing `RECORDS` array indicates a failed lookup. An empty array is a valid result.

## Changes and verification

The [command service](../src/server/services/command.service.js) handles explicit host arrays. Opening uses `badmin hopen` and closing uses `badmin hclose -C` with an administrative comment. Closing prevents new dispatch and leaves current jobs in place. Monitoring adds [persistent tracking](MONITORING.md). Verify each host with `bhosts -l` after a change.

A host job query uses the scheduler's `-m` filter. The requeue route separately requests running and suspended jobs, deduplicates and validates numeric IDs, then calls `brequeue` sequentially. Inspect job-level results and confirm queue placement. A task may lose unsaved work. Do not infer requeue scope from the running-jobs panel alone.

## GPUs, reports and naming

GPU discovery uses `bhosts -w -gpu` and host-level allocation details. Live samples require noninteractive SSH and `nvidia-smi` on the target. Provision known host keys and check remote command access as the service account. A missing sample cannot establish that a GPU is free.

Report sampling uses job and host snapshots. Set `LAB_GROUP_SUFFIX` for primary group attribution. Check `id -gn alice` when a user falls under unknown. Use unique short names across DNS domains for inventory and hardware correlation. See [site settings](ADAPTING.md).

If the shell works interactively but fails in the service, compare PATH, `LSF_ENVDIR`, effective user, locale, client version and scheduler permissions. [Shell integration](BASH-INTEGRATION.md) explains the text parsers and [troubleshooting](TROUBLESHOOTING.md) covers partial results.
