# Reporting and infrastructure metrics

## Interpret a usage report

The service samples job and host state every 15 minutes. The first interval starts when the server starts. A new installation may have no reports yet. Host samples include idle machines. The job sampler skips empty user sets. A missing sample is not a verified zero.

| Measure | Calculation | Interpretation |
| --- | --- | --- |
| User total | Largest observed job count for that user in the period | Peak concurrency in the sampled data |
| User average | Sum of observed counts divided by that user's samples | Average while represented in the data |
| Lab total | Sum of individual user peaks in that lab | Peaks may occur at different times |
| Host utilization | Running count relative to configured maximum | Scheduler occupancy, distinct from CPU load |
| Host coverage | Distinct observed timestamps divided by expected intervals through the period | Check for downtime and collection gaps |
| Total jobs processed or submitted | Sum of host or user peaks, depending on the view | Cannot establish the number of unique completed jobs |

For example, two users with separate peaks of ten jobs contribute 20 to the aggregate even if their workloads never overlap. A short job can start and end between polls. Use native accounting records for exact throughput, wall time or chargeback.

## Generate and export

1. In **Reports**, verify the latest sample and capture status. Select user or host data and the weekly or monthly tab.
2. Choose **Update Reports** to rebuild current aggregates. Compare summary totals with the ranked rows. The top view is a subset.
3. Download the desired CSV. Choose all rows for independent analysis. Check the scope, period and coverage before sharing.
4. For historical user data, list cached periods and fetch an existing aggregate. GET does not generate missing periods. ISO week 01 can start in December of the previous calendar year.

With the [API session](API-REFERENCE.md#login-and-probes) and a private output directory:

```bash
umask 077
curl -fsS -b "$jar" "$base/api/reports/available" | jq .
curl -fsS -b "$jar" -H 'Content-Type: application/json' \
  -d '{"type":"current","force_refresh":true}' "$base/api/reports/generate" | jq '.success'
curl -fsS -b "$jar" -H 'Content-Type: application/json' \
  -d '{"type":"weekly-hosts","scope":"all"}' "$base/api/reports/download" -o weekly-hosts.csv
```

Keep downloads out of source control. The lab cache is `DATA_DIR/reports/user-labs.json`. Check primary groups and `LAB_GROUP_SUFFIX` when users appear as unknown. The background refresh runs in a fixed 02:00–06:59 server-local window. A manual refresh is available via `POST /api/reports/update-labs`.

## Configure Overview signals

The read-only Grafana summary is independent of usage snapshots. Supply a Grafana organization with a Zabbix datasource and a service credential with permission to discover and query it. Prefer `GRAFANA_SERVICE_TOKEN`. Username/password mode uses Grafana's login endpoint and cookies. Example filters below are illustrative.

```dotenv
GRAFANA_INFRA_ENABLED=true
GRAFANA_BASE_URL=https://grafana.example.org
GRAFANA_ORG_ID=1
GRAFANA_ZABBIX_DATASOURCE_NAME=Zabbix
GRAFANA_ACCESS_HOST=cluster-summary
GRAFANA_TOTAL_NODES_GROUP=Compute
GRAFANA_TOTAL_USERS_GROUP=Scheduler
GRAFANA_ACTIVE_USERS_GROUP=Usage
GRAFANA_PROTOCOL_NODES_GROUP=Storage
GRAFANA_ITEM_MAP='{"totalNodes":"Available nodes","runningJobs":"Jobs running","powerKw":"Facility kW"}'
GRAFANA_TIMEOUT_MS=8000
GRAFANA_CACHE_TTL_MS=60000
```

Set the credential separately. The host filter and groups must identify the intended series. Use the [field mapping list](ADAPTING.md) for other metrics. Confirm source units for percentages, kW and TB. The client can select the first matching datasource type, so verify results carefully when multiple sources are present. The optional Elasticsearch query counts records in the selected source for the trend. Restrict that source to relevant GPFS events.

After restart inspect `GET /api/infrastructure/summary`. Compare a host count and a job count with Grafana. Check `asOf`, `partial`, `errors` and each value. An available summary can still have null fields. Wait one cache interval after changing the source. When data is missing, check source permissions, group and item filters, certificate trust and reachability. LSF remains authoritative for scheduling.
