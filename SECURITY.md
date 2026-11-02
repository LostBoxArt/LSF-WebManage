# Security Policy

## Supported versions

LSF-WebManage is alpha software. Only the latest commit on `main` receives security fixes.

## Reporting a vulnerability

Do not open a public issue for a security problem.

- Preferred: use GitHub's private vulnerability reporting — **Security → Report a vulnerability** on https://github.com/LostBoxArt/LSF-WebManage
- Alternative: email the maintainers at the address listed on the repository profile.

Please include the affected version or commit, a description of the issue, and reproduction steps. You will get an acknowledgement, and a fix or mitigation plan once the report has been assessed.

## Security-relevant configuration

A few settings materially affect the security of a deployment:

- `SESSION_SECRET` — set a long random value; the default is not safe.
- `WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH` — a bcrypt hash, never a plaintext password. Rotate it when access changes.
- `ADMIN_GROUP` — group membership is the authorization boundary for authenticated users. Keep it narrow.
- `ZABBIX_API_KEY` — grants access to the API-key-authenticated `/api/zabbix/*` endpoints. Treat it as a credential.
- `GRAFANA_INSECURE_SKIP_TLS_VERIFY` — intended for staging only. Do not enable it against production Grafana.
- `TOWER_TOKEN`, `INVENTORY_INTEGRATION_TOKEN`, `HPE_PASS`, `DELL_PASS`, `LXCA_PASS` — secrets; supply them through the environment, never in a committed file.

The application executes LSF and system commands on behalf of authenticated users. Run it as a dedicated, least-privilege system user and restrict network access to the UI.

## Scope

Reports about the hosting environment, clusters you operate, or third-party services (LSF, Spectrum Scale, Tower, Zabbix, Grafana) are out of scope unless LSF-WebManage itself contributes to the issue.


## Deployment expectations (alpha)

- The server binds to `127.0.0.1` by default. If you expose it, put it behind a
  TLS reverse proxy that authenticates users; the app has no TLS listener.
- Reports and error-log endpoints require a session (like the rest of the API).
  Health/readiness endpoints stay anonymous for monitoring.
- TUI access needs `TUI_CLIENT_TOKEN` and is root-equivalent; treat the token
  like an admin password and give it to nobody who should not run host actions.
- Tower callbacks require `TOWER_CALLBACK_TOKEN`; enable Tower only with it set.
- Data files are created 0600 inside `DATA_DIR`; keep the directory 0700 and
  `.env` 0600.
- Known alpha gaps: no login rate-limit tuning beyond a basic per-IP throttle,
  no CSRF tokens (the API accepts JSON only and cookies are SameSite=Lax), the
  report/download endpoints have no role check beyond session auth, and the
  optional SMTP integration does not verify TLS unless you configure it.
