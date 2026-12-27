# Zabbix integration reference

The inbound API translates a monitoring event into an LSF host close and a maintenance session. Grafana queries for the Overview dashboard use separate settings. Start with the [quick start](ZABBIX-QUICK-START.md).

## Choose the source policy

- **Node agent** — leave `ZABBIX_REQUIRE_HOST_SELF=true`. The request IP must match the host's DNS answers. For a short name with `CLUSTER_HOST_DOMAIN` set, verify both the short name and FQDN resolve from the backend. Check NAT and forwarding at the trusted proxy.
- **Central webhook** — a central sender normally cannot pass the self-check. Restrict the route at the proxy to the expected sender, then set `ZABBIX_REQUIRE_HOST_SELF=false` only if that sender may request maintenance across the cluster. Apply a host allowlist in the monitoring action. Test rejected sources before enabling the trigger.

## Credentials

Enable with `ZABBIX_ENABLED=true`. Send the secret in `X-API-Key` over verified TLS. The [key lifecycle routes](API-REFERENCE.md#zabbix) accept a local admin session or trusted TUI credential. Create a labeled key per sender with an optional future ISO `expiresAt`. Save the returned `key` once. Listing returns masked records. Stored key hashes and metadata live in `DATA_DIR/zabbix-keys.json`. Protect backups and verify the key survives a service restart.

An optional `ZABBIX_API_KEY` in the environment remains valid independently of stored keys. Remove or replace it in the environment and restart to revoke it. A Zabbix key also permits [power reads and refreshes](POWER.md). There is no read-only key class.

## Requests and outcomes

| Request under `/api/zabbix` | Result |
| --- | --- |
| `GET /health` | `status: operational` and aggregate active, completed, failed and total counts. |
| `GET /status/node001` | `monitoring.active` and, if present, session ID, status, count, flags, time, user and reason. A rebooting session can have `active:false`. |
| `POST /monitor` | Validates input and source, closes the host if necessary and starts monitoring. Returns session ID, host, requested flags and `status: monitoring_started` on acceptance. |

Use a single LSF host and a clear reason. Optional `user` defaults to `zabbix`. `reboot` defaults to the Tower switch and `reopen` defaults to true. With Tower disabled, an explicit reboot request returns HTTP 503 before the host closes. Always supply real JSON booleans. A string such as `"false"` returns HTTP 400. Reopen only applies after reboot. A repeated trigger can restart an active drain only when its automation choices match. Suppress duplicate problems, escalations and recovery events upstream.

The monitor and API-key power routes share an in-memory limit of 100 calls per minute per key. Status and health use key authentication without that limiter. On 429 back off and check current state before resending. On 400 inspect the payload and DNS. On 401 check the header, on 403 verify the key and source, and on 503 verify the enable switch. On 500 or timeout inspect LSF and session history.

HTTP 409 indicates conflicting maintenance settings or a reboot in progress. HTTP 503 can indicate that the service could not verify LSF status before closing. If monitoring fails to start after a close, the service leaves the host closed. Inspect LSF, active sessions and Tower before retrying or reopening manually.

Follow the [webhook setup](ZABBIX-WEBHOOK.md) for a complete test and [monitoring guide](MONITORING.md) for failure recovery.
