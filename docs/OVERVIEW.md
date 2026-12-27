# Operator manual

LSF-WebManage lets a cluster administrator inspect scheduling, stage host changes, follow drains and review usage. The browser and [terminal client](TUI-GUIDE.md) use one service account on the server. Check that you have opened the intended installation before changing a host. The [gallery](../README.md#screenshots) uses synthetic data. Labels can differ from your build.

## Start a shift

1. Sign in with a configured local administrator or an authorized system account. Use the refresh control after an outage or a long idle period.
2. On **Overview**, inspect priority issues, queue pressure and recent actions. Compare a surprising count with `bhosts -w` or `bqueues -w` on the same cluster. A failed query or missing integration does not establish a healthy state.
3. Open a summary card to narrow **Hosts**. **Free** means open with zero running jobs. **Busy** and **Full** describe scheduler conditions. **Closed** is for administrative closures. Check the exact LSF status before intervening.
4. Use **Monitoring** to find drains started by another administrator. Check the operator, reason and intended reboot/reopen settings before taking over. Infrastructure metrics and Inventory add context. Neither authorizes a host change.

**Last full refresh** records when all enabled dashboard requests last returned usable responses. If a request fails, the console marks the source **stale** when it has a previous result and **unavailable** otherwise. Other sources continue to update. Verify stale counts directly in LSF before acting. GPFS health runs separately. After a GPFS error use **Refresh** to retry.

## Investigate a host

Search by short hostname and open the host detail. Compare status, running jobs, maintenance state, last action and any administrative reason. Inspect job IDs and owners before interrupting work. If enabled, consult **HW State** for vendor health, management access and power. A missing sensor, a stale snapshot and a powered-off server need different responses. Check the collection time and failed vendors first.

For a GPU issue, compare the scheduler's allocation with the live GPU query. The latter needs SSH from the service account. If Inventory is enabled, verify the serial and rack before sending a technician. A BMC link opens a separate system with its own login.

## Drain for maintenance

1. In **Hosts**, clear old selections. Select one test host, or a reviewed list. Opening the detail panel and selecting rows serve different purposes. Check the final target names and count, particularly after filtering or using the entire view.
2. Choose **Monitor until empty** for a tracked drain. Record a reason and a change reference. A simple **Close** prevents new dispatch without starting a drain session.
3. For manual work, leave reboot off. To use automation, verify the [Tower workflow](MONITORING.md#tower-workflow) and decide whether LSF may reopen after reboot. Review the confirmation before submitting once.
4. Inspect each result. A batch can partially succeed. Follow the host in **Monitoring**, where you can inspect running jobs. A service restart reloads saved sessions.
5. When `RUN` reaches zero, check suspended jobs and any workloads outside LSF separately. With reboot off, the host stays closed. Perform the work, verify its health and use **Open** when it can accept new jobs. Check the resulting state and audit history.

Stopping a session stops local tracking. Check the real LSF state and any submitted Tower job separately. A replacement drain must match the active reboot and reopen choices. See [recovery procedures](MONITORING.md#recovery).

**Requeue jobs** interrupts work. Verify job ownership, restartability and the destination capacity first. Review the host and affected job list, submit once, then check per-job errors and the new queue state. A partial requeue cannot be undone by reopening the host.

## Storage

With `GPFS_ENABLED=true`, use **GPFS** to refresh cluster health, select a degraded node and inspect the component and reason. Compare with `mmhealth node show -N node001`. Fix the cause before resolving a named event. Check the resolved node list before **Resolve event** or **Start GPFS**. The scope `all` covers the cluster. Refresh again and confirm the expected change. A request timeout does not prove that the storage command stopped. See [command mappings](BASH-INTEGRATION.md).

## Reports and exports

Choose user or host reports, then weekly or monthly. Check the capture status, last sample and period. Weekly identifiers use the ISO week-year. A new deployment needs samples before meaningful aggregation. **Update Reports** requests current aggregates. Inspect the summary and top consumers, then download the appropriate CSV scope. Keep exports private because they contain user and host details.

See [report calculations and examples](REPORTS.md) before comparing totals. Usage is sampled every 15 minutes. Short jobs can fall between samples and long jobs may appear in multiple samples. Use scheduler accounting for billing. Lab attribution comes from the primary group and [configured suffix](ADAPTING.md). Power data has a [separate collection schedule](POWER.md).

## End a shift

Record hosts that must remain closed, running automation IDs and expected follow-up times in your operations log. Check [notification delivery](NOTIFICATIONS.md), clear selected hosts and sign out. Logout ends the browser session. Background work continues.

For deployment, use the [installation manual](INSTALLATION.md). For missing data or failed changes, start with [troubleshooting](TROUBLESHOOTING.md).
