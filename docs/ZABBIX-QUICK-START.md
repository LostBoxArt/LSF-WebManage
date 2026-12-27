# Zabbix quick start

Use a staging installation. The monitoring endpoint closes hosts and can reboot them. The supplied test script sends only GET requests.

1. Set `ZABBIX_ENABLED=true`. Leave `ZABBIX_REQUIRE_HOST_SELF=true` for requests originating on each node. For a central Zabbix server, review the [source policy](ZABBIX.md#choose-the-source-policy) first.
2. Restart the backend. Sign in as a local administrator using the [cookie example](API-REFERENCE.md#login-and-probes). In a private Bash session with jq and shell tracing disabled, create a credential:

```bash
record=$(curl -fsS -b "$jar" -H 'Content-Type: application/json' \
  -d '{"label":"staging-monitor"}' "$base/api/zabbix/keys")
export API_KEY=$(printf '%s' "$record" | jq -er '.key')
key_id=$(printf '%s' "$record" | jq -er '.keyInfo.id')
unset record
export API_BASE_URL="$base/api/zabbix"
bash scripts/test-zabbix-api.sh
```

3. Expect health 200, invalid key 403, missing key 401 and status 200. A status response for an unmonitored name is valid. No host has been changed.
4. Transfer the key through your secret manager. Follow the [webhook setup](ZABBIX-WEBHOOK.md) for a controlled test. Each recipient should have a separate stored key. For an HTTP 409 or 503 on a monitoring request, inspect the plan and scheduler state before retrying. See [requests and outcomes](ZABBIX.md#requests-and-outcomes).
5. To remove this test key, use the same administrator session:

```bash
curl -fsS -b "$jar" -X DELETE "$base/api/zabbix/keys/$key_id"
unset API_KEY key_id
curl -fsS -b "$jar" -X POST "$base/api/auth/logout"
```

For rotation, issue and verify the replacement before revoking the old key. See [integration reference](ZABBIX.md).
