#!/usr/bin/env bash
# Read-only integration checks. Pass the key via the environment, never argv.
set -euo pipefail
base=${API_BASE_URL:-http://127.0.0.1:3001/api/zabbix}
: "${API_KEY:?Set API_KEY to a Zabbix integration key}"
case "$base" in
  https://*|http://127.0.0.1:*|http://localhost:*) ;;
  *) echo 'Use HTTPS or a loopback URL.' >&2; exit 2 ;;
esac
check_status() {
  local path=$1 expected=$2 key=$3 actual
  actual=$(printf 'X-API-Key: %s\n' "$key" |
    curl -q -sS --max-time 15 --output /dev/null --write-out '%{http_code}' --header @- "$base/$path")
  if [[ "$actual" != "$expected" ]]; then
    echo "GET $path returned $actual, expected $expected" >&2
    exit 1
  fi
  echo "GET $path returned $expected"
}
check_status health 200 "$API_KEY"
check_status health 403 invalid
check_status health 401 ''
check_status status/node001 200 "$API_KEY"
