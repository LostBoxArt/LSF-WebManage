# Installation and upgrades

## Choose a host

Use one Linux LSF client with a local filesystem for sessions and state. Run a single backend process per state directory. Each process starts its own schedulers. Install Node 22.13+ on the 22.x line or Node 24+, npm, Bash, OpenSSL and LSF clients supporting JSON. Python 3.10+ is recommended for the optional vendor collectors. They use the standard library.

The examples use `/opt/lsf-webmanage` and a dedicated unprivileged account named `webmanage`. Adapt the [unit](../lsf-webmanage.service) and paths together. Create it with `useradd --system --shell /sbin/nologin --home-dir /var/lib/lsf-webmanage webmanage`. To open, close and requeue hosts and other users' jobs, list it under `ADMINISTRATORS` in `lsf.cluster.<name>` (or as a host or queue administrator) and run `badmin reconfig`. The service account executes commands for all operators.

## Prepare the checkout

Start with [LSF only](FEATURES.md). The two report directories and `LSF_WEBMANAGE_URL` in the example below are optional. When upgrading from alpha.2, review the [new switches](FEATURES.md#upgrading-from-007-alpha2) before restarting.

Use the [quickstart](../README.md#quickstart) in a new checkout. Build as an unprivileged release owner. Use `npm ci` on the target OS and architecture because SQLite has a native binding. Keep source, scripts, dependencies and the unit read-only for the service account. If using the example layout, place the checkout under `/opt/lsf-webmanage` before installing the unit.

For systemd, edit the protected `.env` created during setup. Replace these entries in place. Keep the generated signing secret and local hash.

```dotenv
HOST=127.0.0.1
PORT=3001
SERVER_BASE_URL=https://manage.example.org
COOKIE_SECURE=true
TRUST_PROXY=1
DATA_DIR=/var/lib/lsf-webmanage
SESSION_DB_DIR=/var/lib/lsf-webmanage
LOG_DIR=/var/log/lsf-webmanage
HW_STATE_REPORT_DIR=/var/lib/lsf-webmanage/hw-state
POWER_REPORT_DIR=/var/lib/lsf-webmanage/power-reports
LSF_WEBMANAGE_URL=http://127.0.0.1:3001
ADMIN_GROUP=cluster-operators
```

This example assumes exactly one trusted TLS proxy. For direct loopback testing, leave `COOKIE_SECURE=false` and `TRUST_PROXY` unset. Use a dedicated state directory because the process sets directory permissions. Give systemd access to the environment file and keep it mode 0600. Do not source it as shell code. Vite embeds `VITE_*` during the build. Never put secrets in those variables.

## Verify identity and runtime

The unit expects `/usr/bin/node` and sets a minimal PATH. Supply absolute values for PATH, `LSF_ENVDIR` and other required LSF variables in the environment file. A systemd environment file cannot execute the LSF profile. Test with the same values as the unit.

```bash
/usr/bin/node --version
getent group cluster-operators
id -Gn operator
bhosts -w
bhosts -o "HOST_NAME STATUS RUN MAX NJOBS" -json
bjobs -u all -o "user stat" -json
bqueues -w
```

Run LSF checks as the service user. Test an authorized and an unauthorized account in staging. System authentication uses NSS and PAM through `getent`, `id` and `su`. PAM must support password verification from the service without a terminal. A local login can be used independently. Keep the initial admin password in a secret manager. To remove local access, clear both local variables and any extra users, then restart.

## Install the service

As the system administrator, from the checkout, after configuring the account and paths:

```bash
install -m 0644 lsf-webmanage.service /etc/systemd/system/lsf-webmanage.service
systemctl daemon-reload
systemctl enable --now lsf-webmanage.service
systemctl status lsf-webmanage.service --no-pager
curl -fsS http://127.0.0.1:3001/api/health
curl -fsS http://127.0.0.1:3001/api/health/ready
```

The unit creates the state and log directories. Liveness returns `ok`. Readiness requires accessible logs and output from LSF. A 503 can be expected off-cluster. Allow up to ten seconds for the probe cache to expire.

## Publish behind a TLS proxy

Restrict access to administrators, authenticate at the proxy and keep the application login enabled. Preserve the external Host including any nonstandard port. Overwrite untrusted forwarding headers. For nginx, inside an existing authenticated HTTPS server block with one direct proxy hop:

```nginx
location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_read_timeout 360s;
}
```

Test login, refresh, live logs and logout through the public origin. Configure machine access separately for any enabled TUI, Zabbix or Tower clients. Keep machine endpoints restricted to their permitted sources and require the application credentials. Validate forwarded IPs before relying on Zabbix self-checks.

## Enable optional integrations

Start with [site configuration](ADAPTING.md). Enable one integration at a time. Use [Grafana and reporting](REPORTS.md), [notifications](NOTIFICATIONS.md), [Tower](MONITORING.md), [Zabbix](ZABBIX-QUICK-START.md), [Inventory](INVENTORY.md), [hardware](HW-STATE.md) and [power](POWER.md). Check disabled and unavailable states as well as success. Set log rotation and retention for private snapshots, reports and histories.

## Upgrade and rollback

1. Record the current commit, Node version, unit and configuration. Coordinate active drains, callbacks and upcoming reopens. Stop new changes and check outstanding jobs in Tower.
2. Review the [changelog](../CHANGELOG.md) and [integration upgrades](FEATURES.md#upgrading-to-007-alpha6). For Tower, confirm the service can read the job ID and status of an existing workflow before enabling automated maintenance. Build a separate checkout and run the [staging checklist](STAGING-CHECKLIST.md). Preserve the existing installation for rollback.
3. Stop the service. Back up the entire state directory, any separate SQLite directory including sidecars, report directories, log history and configuration with restricted permissions. Keep the signing secret stable if sessions must survive.
4. Switch the unit or installation path to the new checkout. Reapply the environment securely, reload systemd if the unit changed, start and check both probes. Compare the `version` returned by `GET /api/health` with `node -p "require('./package.json').version"`. Check the served JS and CSS against the new build. Confirm sessions, host status and cached reports. Review failed history for alias conflicts.
5. If verification fails, stop the service, restore the previous checkout and compatible configuration. Reconcile actual host and Tower state before restoring any saved automation. Replaying an old snapshot can repeat an action. Start one instance and repeat the checks.
