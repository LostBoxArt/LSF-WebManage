# Inventory integration (optional)

This repository includes an optional client. [LSF-Inventory](https://github.com/LostBoxArt/LSF-Inventory) implements the endpoint below; any service with a compatible read-only endpoint works too. Leave it disabled if you have neither. LSF determines fleet membership.

## What it does

When enabled, host detail pages are enriched with asset and placement data
from the Inventory service: lifecycle state, rack/room, serial number, model,
chassis and an inventory link. Other fields are accepted but not rendered yet. It is read-only: the client
never writes to the Inventory service and never blocks a host action on it.

## How LSF-WebManage talks to it

```
GET {INVENTORY_BASE_URL}/api/integration/hosts?hostnames=<csv>&lifecycle=all
Authorization: Bearer <INVENTORY_INTEGRATION_TOKEN>
Accept: application/json
```

* `hostnames` — one or more names, short or FQDN (the client requests the name supplied by the host view).
* `lifecycle` — `active`, `archived` or `all` (the client always asks `all`).

The response must contain a `rows` array. The client renders the first row and
accepts these fields (all optional except `hostname`):

| Field | Used for |
| --- | --- |
| `query_hostname`, `hostname`, `short_hostname` | Matching and display |
| `host_class` | Physical / Virtual badge |
| `status`, `status_source` | Lifecycle status and how it was derived |
| `last_seen` | Last contact |
| `archived`, `archive_reason`, `archive_notes`, `archived_at` | Archive banner |
| `removal_date`, `removed_by`, `archive_source` | Removal metadata |
| `manufacturer`, `model_name`, `serial_number` | Hardware panel |
| `rack`, `rack_place`, `dcim_chassis`, `room_name`, `cage_name` | Placement panel |
| `install_date`, `updated_at` | Dates |

Example response:

```json
{
  "rows": [
    {
      "query_hostname": "node001",
      "hostname": "node001.example.com",
      "short_hostname": "node001",
      "host_class": "Physical",
      "status": "OK",
      "status_source": "ping",
      "last_seen": "2026-01-15T08:00:00Z",
      "archived": 0,
      "manufacturer": "Dell Inc.",
      "model_name": "PowerEdge R760",
      "serial_number": "SN0000000",
      "rack": "R01",
      "rack_place": "U-10",
      "dcim_chassis": "CHASSIS 001",
      "room_name": "Data Center A",
      "cage_name": "Rack A",
      "install_date": "2024-01-01",
      "updated_at": "2026-01-15T07:00:00Z"
    }
  ]
}
```

Errors are tolerated: a non-2xx response or timeout marks the panel
"unavailable", and a 2xx response without usable `rows` shows the host as not found.
Host actions continue normally. Responses are cached for
`INVENTORY_CACHE_TTL_MS`.

## Configuration

| Variable | Meaning |
| --- | --- |
| `INVENTORY_ENABLED` | `true` to turn the integration on. `INVENTORY_BASE_URL` and `INVENTORY_INTEGRATION_TOKEN` must also be set |
| `INVENTORY_BASE_URL` | Base URL of the Inventory service (no trailing API path) |
| `INVENTORY_INTEGRATION_TOKEN` | Bearer token for the lookup endpoint |
| `INVENTORY_TIMEOUT_MS` | Request timeout (default 5000) |
| `INVENTORY_CACHE_TTL_MS` | Per-host cache TTL (default 60000) |

With `INVENTORY_ENABLED=false`, or without a base URL or token, the console hides the asset panel and the API returns
`enabled: false`, `available: false`, `found: false` and `context: null`. `/api/features` reports only the switch, so it can show `inventory: true` while lookups are still disabled.

The same switch controls Python hardware enrichment. When off, the collector skips Inventory even if credentials remain set. Without this classification, physical machines absent from all vendor managers cannot be distinguished from VMs. Power collection uses the LSF host list directly.

## Implementing a compatible endpoint yourself

Any HTTP service can satisfy the contract above. Minimal examples:

**FastAPI (Python)**

```python
import os
from fastapi import FastAPI, Header, HTTPException

app = FastAPI()
TOKEN = os.environ["INVENTORY_INTEGRATION_TOKEN"]
if not TOKEN:
    raise RuntimeError("Configure an inventory token")

@app.get("/api/integration/hosts")
def integration_hosts(hostnames: str, lifecycle: str = "active",
                      authorization: str = Header(default="")):
    if authorization != f"Bearer {TOKEN}":
        raise HTTPException(status_code=401, detail="unauthorized")
    wanted = {h.strip().lower() for h in hostnames.replace(",", " ").split() if h.strip()}
    rows = []
    for name in wanted:
        rows.append({
            "query_hostname": name,
            "hostname": f"{name}.example.com",
            "short_hostname": name,
            "host_class": "Physical",
            "status": "OK",
            "status_source": "static",
            "archived": 0,
        })
    return {"rows": rows}
```

**Express (Node)**

```js
app.get('/api/integration/hosts', (req, res) => {
  if (!process.env.INVENTORY_INTEGRATION_TOKEN || req.headers.authorization !== `Bearer ${process.env.INVENTORY_INTEGRATION_TOKEN}`) {
    return res.status(401).json({ detail: 'unauthorized' });
  }
  const wanted = String(req.query.hostnames || '').split(/[\s,]+/).filter(Boolean);
  res.json({
    rows: wanted.map((name) => ({
      query_hostname: name,
      hostname: `${name}.example.com`,
      short_hostname: name,
      host_class: 'Physical',
      status: 'OK',
      archived: 0
    }))
  });
});
```

Smoke test:

```bash
curl -sS -H "Authorization: Bearer $INVENTORY_INTEGRATION_TOKEN" \
  "$INVENTORY_BASE_URL/api/integration/hosts?hostnames=node001&lifecycle=all" | jq .
```
