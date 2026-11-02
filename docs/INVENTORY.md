# Inventory integration (optional)

> **Status: the Inventory service is not published yet.** It is a separate
> project that is planned for release as its own FOSS project
> later. Until then this repository ships only the *client* side of the
> integration. LSF-WebManage runs fully without it, and nothing here is
> required for host management, monitoring, GPFS or reports.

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

* `hostnames` — one or more names, short or FQDN (the client sends the short
  host name it is showing).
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

Errors are tolerated: any non-2xx, timeout or malformed body marks the panel
"unavailable" and host actions continue normally. Responses are cached for
`INVENTORY_CACHE_TTL_MS`.

## Configuration

| Variable | Meaning |
| --- | --- |
| `INVENTORY_ENABLED` | `true` to turn the integration on |
| `INVENTORY_BASE_URL` | Base URL of the Inventory service (no trailing API path) |
| `INVENTORY_INTEGRATION_TOKEN` | Bearer token; the service returns `503` when it has none configured |
| `INVENTORY_TIMEOUT_MS` | Request timeout (default 5000) |
| `INVENTORY_CACHE_TTL_MS` | Per-host cache TTL (default 60000) |

Leaving any of the first three empty disables the feature — the UI then hides
the inventory panel and the API returns
`{ "enabled": false, "available": false, "found": false, "context": null }`.

The Python collectors also read `INVENTORY_BASE_URL` /
`INVENTORY_INTEGRATION_TOKEN` to enrich hardware and power reports when the
variables are set.

## Running without the Inventory service

Do nothing: leave `INVENTORY_ENABLED` unset. This is the supported default for
the alpha. The host detail page shows no inventory section; every other
feature works.

## Implementing a compatible endpoint yourself

Any HTTP service can satisfy the contract above. Minimal examples:

**FastAPI (Python)**

```python
from fastapi import FastAPI, Header, HTTPException

app = FastAPI()
TOKEN = "replace-me"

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
  if (req.headers.authorization !== `Bearer ${process.env.INVENTORY_INTEGRATION_TOKEN}`) {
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

## Roadmap

The upstream Inventory service (FastAPI + SQLite: physical and virtual host
records, refresh from inventory sources, archive lifecycle) will be published
separately. When it is, this document will link to it and describe its own
deployment. Until then, treat this page as the complete integration contract.
