#!/usr/bin/env python3
"""Collect hardware state for the cluster from HPE OneView, Dell OpenManage
Enterprise and Lenovo XClarity Administrator.

Writes a normalized JSON snapshot consumed by the LSF-WebManage backend
(``src/server/utils/hwStateStore.js``) and surfaced in the "HW State" tab.

Design mirrors ``all_vendor_power_cpu_report.py``: stdlib only, verified TLS, one fleet-wide request per vendor, and per-vendor failures degrade to
a recorded error rather than aborting the run.

Environment:
    HPE_BASE / HPE_USER / HPE_PASS                 (required for HPE)
    DELL_BASE / DELL_USER / DELL_PASS              (required for Dell)
    LXCA_BASE / LXCA_USER / LXCA_PASS              (required for Lenovo)
    INVENTORY_BASE / INVENTORY_BASE_URL            (asset enrichment)
    INVENTORY_INTEGRATION_TOKEN
    MANAGE_BASE                                    (cluster host list)
"""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib import request

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib.cluster_hosts import (  # noqa: E402
    normalize_host,
    resolve_cluster_hosts,
    configured_vendors,
    inventory_enabled,
    vendor_ssl_context,
)


HPE_BASE = os.getenv("HPE_BASE", "").rstrip("/")
DELL_BASE = os.getenv("DELL_BASE", "").rstrip("/")
LXCA_BASE = os.getenv("LXCA_BASE", "").rstrip("/")

HPE_API_VERSION = os.getenv("HPE_API_VERSION", "8400")

SNAPSHOT_VERSION = 1

# --- Normalized vocabularies -------------------------------------------------
# health:      ok | warning | critical | unknown | offline | unmanaged
# power_state: on | off | transitioning | unknown
# access:      online | offline | unmanaged | unknown

HPE_HEALTH = {
    "ok": "ok",
    "warning": "warning",
    "critical": "critical",
    "disabled": "offline",
    "unknown": "unknown",
}

HPE_ACCESS = {
    "monitored": "online",
    "profileapplied": "online",
    "noprofileapplied": "online",
    "applyingprofile": "online",
    "removingprofile": "online",
    "adding": "online",
    "removing": "offline",
    "unmanaged": "unmanaged",
    "unsupported": "unmanaged",
    "removefailed": "offline",
    "addfailed": "offline",
}

# OpenManage Enterprise status rollup codes.
DELL_HEALTH = {
    1000: "ok",
    2000: "unknown",
    3000: "warning",
    4000: "critical",
    5000: "unknown",
}

# OpenManage Enterprise power state codes.
DELL_POWER = {
    17: "on",
    18: "off",
    20: "transitioning",
    21: "transitioning",
}

LXCA_HEALTH = {
    "normal": "ok",
    "noncritical": "warning",
    "non-critical": "warning",
    "warning": "warning",
    "minor": "warning",
    "major": "critical",
    "critical": "critical",
    "offline": "offline",
    "unknown": "unknown",
    "pending": "unknown",
}

LXCA_ACCESS = {
    "online": "online",
    "offline": "offline",
    "partial": "online",
    "pending": "unknown",
    "unknown": "unknown",
}

# XClarity powerStatus enum.
LXCA_POWER = {
    0: "unknown",
    5: "off",
    8: "on",
    9: "transitioning",
    18: "off",
}


def utc_now_stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def require_env(var_name: str) -> str:
    value = os.getenv(var_name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {var_name}")
    return value


def blank_row(host: str, vendor: str | None = None) -> dict[str, Any]:
    return {
        "host": host,
        "vendor": vendor,
        "health": "unknown",
        "health_detail": None,
        "power_state": "unknown",
        "access": "unknown",
        "model": None,
        "serial": None,
        "bmc_address": None,
        "last_seen": None,
    }


def _clean(value: Any) -> Any:
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


# --- HPE OneView -------------------------------------------------------------

def collect_hpe_state(target_host: str | None = None) -> list[dict[str, Any]]:
    user = require_env("HPE_USER")
    password = require_env("HPE_PASS")

    ctx = vendor_ssl_context()
    login = request.Request(
        HPE_BASE + "/rest/login-sessions",
        data=json.dumps({"userName": user, "password": password}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with request.urlopen(login, context=ctx, timeout=30) as resp:
        token = json.loads(resp.read().decode())["sessionID"]

    headers = {"auth": token, "X-API-Version": HPE_API_VERSION}

    members: list[dict[str, Any]] = []
    start = 0
    count = 500
    while True:
        req = request.Request(
            HPE_BASE + f"/rest/server-hardware?start={start}&count={count}",
            headers=headers,
        )
        with request.urlopen(req, context=ctx, timeout=60) as resp:
            payload = json.loads(resp.read().decode())

        page = payload.get("members") or []
        members.extend(page)

        total = int(payload.get("total") or 0)
        start += count
        if start >= total or not page:
            break

    rows: list[dict[str, Any]] = []
    for member in members:
        host = normalize_host(str(member.get("name") or ""))
        if not host or (target_host and host != target_host):
            continue

        status = str(member.get("status") or "").strip().lower()
        state = str(member.get("state") or "").strip().lower()
        power = str(member.get("powerState") or "").strip().lower()

        # stateReason is frequently the literal "NotApplicable"; fall back to
        # the lifecycle state, which is what an operator actually wants to see.
        reason = _clean(member.get("stateReason"))
        if reason and reason.lower() in ("notapplicable", "none"):
            reason = None

        row = blank_row(host, "HPE")
        row["health"] = HPE_HEALTH.get(status, "unknown")
        row["health_detail"] = reason or _clean(member.get("state"))
        row["power_state"] = power if power in ("on", "off") else "unknown"
        row["access"] = HPE_ACCESS.get(state, "unknown")
        row["model"] = _clean(member.get("model"))
        row["serial"] = _clean(member.get("serialNumber"))

        mp_info = member.get("mpHostInfo")
        if isinstance(mp_info, dict):
            row["bmc_address"] = _clean(mp_info.get("mpHostName"))
            addresses = mp_info.get("mpIpAddresses")
            if not row["bmc_address"] and isinstance(addresses, list) and addresses:
                first = addresses[0]
                if isinstance(first, dict):
                    row["bmc_address"] = _clean(first.get("address"))

        # OneView exposes no last-contact timestamp on this resource.
        row["last_seen"] = None
        rows.append(row)

    return rows


# --- Dell OpenManage Enterprise ---------------------------------------------

def collect_dell_state(target_host: str | None = None) -> list[dict[str, Any]]:
    user = require_env("DELL_USER")
    password = require_env("DELL_PASS")

    ctx = vendor_ssl_context()
    login = request.Request(
        DELL_BASE + "/api/SessionService/Sessions",
        data=json.dumps({"UserName": user, "Password": password, "SessionType": "API"}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with request.urlopen(login, context=ctx, timeout=30) as resp:
        token = resp.headers.get("X-Auth-Token")

    headers = {"X-Auth-Token": token}

    devices: list[dict[str, Any]] = []
    next_url: str | None = DELL_BASE + "/api/DeviceService/Devices?$top=500"
    while next_url:
        req = request.Request(next_url, headers=headers)
        with request.urlopen(req, context=ctx, timeout=60) as resp:
            payload = json.loads(resp.read().decode())

        devices.extend(payload.get("value") or [])

        link = payload.get("@odata.nextLink")
        next_url = (DELL_BASE + link) if link else None

    rows: list[dict[str, Any]] = []
    for device in devices:
        raw_name = device.get("DeviceName") or device.get("Identifier") or ""
        host = normalize_host(str(raw_name))
        if not host or (target_host and host != target_host):
            continue

        try:
            status_code = int(device.get("Status"))
        except (TypeError, ValueError):
            status_code = -1
        try:
            power_code = int(device.get("PowerState"))
        except (TypeError, ValueError):
            power_code = -1

        connected = device.get("ConnectionState")

        bmc_address = None
        management = device.get("DeviceManagement")
        if isinstance(management, list) and management:
            entry = management[0]
            if isinstance(entry, dict):
                bmc_address = _clean(entry.get("NetworkAddress")) or _clean(entry.get("DnsName"))

        row = blank_row(host, "Dell")
        row["health"] = DELL_HEALTH.get(status_code, "unknown")
        row["health_detail"] = f"OME status {status_code}" if status_code >= 0 else None
        row["power_state"] = DELL_POWER.get(power_code, "unknown")
        if connected is True:
            row["access"] = "online"
        elif connected is False:
            row["access"] = "offline"
        row["model"] = _clean(device.get("Model"))
        row["serial"] = _clean(device.get("DeviceServiceTag"))
        row["bmc_address"] = bmc_address
        row["last_seen"] = _clean(device.get("LastStatusTime")) or _clean(device.get("LastInventoryTime"))
        rows.append(row)

    return rows


# --- Lenovo XClarity Administrator ------------------------------------------

LXCA_NODE_ATTRIBUTES = ",".join(
    [
        "name",
        "uuid",
        "FQDN",
        "hostname",
        "overallHealthState",
        "accessState",
        "powerStatus",
        "machineType",
        "model",
        "serialNumber",
        "mgmtProcIPaddress",
    ]
)


def collect_lenovo_state(target_host: str | None = None) -> list[dict[str, Any]]:
    user = require_env("LXCA_USER")
    password = require_env("LXCA_PASS")

    ctx = vendor_ssl_context()
    jar = http.cookiejar.CookieJar()
    opener = request.build_opener(
        request.HTTPCookieProcessor(jar),
        request.HTTPSHandler(context=ctx),
    )

    login_req = request.Request(
        LXCA_BASE + "/sessions",
        data=json.dumps({"UserId": user, "password": password}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    csrf = None
    session_id = None
    try:
        with opener.open(login_req, timeout=30) as resp:
            login_data = json.loads(resp.read().decode())
        session = login_data.get("response", {}).get("session", {})
        csrf = session.get("csrf")
        session_id = session.get("id")

        headers = {"X-Csrf-Token": csrf}
        nodes_req = request.Request(
            LXCA_BASE + f"/nodes?includeAttributes={LXCA_NODE_ATTRIBUTES}",
            headers=headers,
        )
        with opener.open(nodes_req, timeout=120) as resp:
            payload = json.loads(resp.read().decode())

        nodes = payload.get("nodeList") if isinstance(payload, dict) else payload
        if not isinstance(nodes, list):
            nodes = []

        rows: list[dict[str, Any]] = []
        for node in nodes:
            raw_name = node.get("hostname") or node.get("name") or node.get("FQDN") or ""
            host = normalize_host(str(raw_name))
            if not host or (target_host and host != target_host):
                continue

            health = str(node.get("overallHealthState") or "").strip().lower()
            access = str(node.get("accessState") or "").strip().lower()
            try:
                power_code = int(node.get("powerStatus"))
            except (TypeError, ValueError):
                power_code = -1

            machine_type = _clean(node.get("machineType"))
            model = _clean(node.get("model"))

            row = blank_row(host, "Lenovo")
            row["health"] = LXCA_HEALTH.get(health.replace(" ", ""), LXCA_HEALTH.get(health, "unknown"))
            row["health_detail"] = _clean(node.get("overallHealthState"))
            row["power_state"] = LXCA_POWER.get(power_code, "unknown")
            row["access"] = LXCA_ACCESS.get(access, "unknown")
            row["model"] = " ".join(part for part in (machine_type, model) if part) or None
            row["serial"] = _clean(node.get("serialNumber"))
            row["bmc_address"] = _clean(node.get("mgmtProcIPaddress"))
            rows.append(row)

        return rows
    finally:
        if session_id and csrf:
            logout_req = request.Request(
                LXCA_BASE + f"/sessions/{session_id}",
                headers={"X-Csrf-Token": csrf},
                method="DELETE",
            )
            try:
                with opener.open(logout_req, timeout=30):
                    pass
            except Exception:
                pass


# --- Assembly ----------------------------------------------------------------

HEALTH_RANK = {
    "critical": 0,
    "warning": 1,
    "offline": 2,
    "ok": 3,
    "unknown": 4,
    "unmanaged": 5,
}


def is_physical_host(host: str, vendor_reported: set[str], assets: dict[str, dict[str, Any]]) -> bool:
    """Decide whether a cluster host is real hardware worth reporting on.

    VMs have no BMC, no vendor manager entry and no hardware health, so listing
    them only adds noise (and would otherwise show up permanently as
    "unmanaged").

    A host counts as physical when either:

    1. a vendor manager reports it -- being in OneView/OpenManage/XClarity means
       it is physical by definition, and this keeps the check working even if
       Inventory is unavailable; or
    2. Inventory classifies it as ``Physical`` -- this preserves genuine gaps
       when physical machines have no supported manager.

    Anything else (``host_class`` of ``VM``, or no Inventory record at all) is
    excluded.
    """
    if host in vendor_reported:
        return True

    host_class = str((assets.get(host) or {}).get("host_class") or "").strip().lower()
    return host_class == "physical"


def merge_rows(
    vendor_rows: list[dict[str, Any]],
    cluster_hosts: set[str],
    assets: dict[str, dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[str]]:
    """Intersect vendor data with the cluster, keeping the worst health per host.

    Returns ``(rows, excluded_hosts)`` where ``excluded_hosts`` are the cluster
    entries dropped as non-physical.
    """
    by_host: dict[str, dict[str, Any]] = {}

    vendor_reported = {
        row["host"] for row in vendor_rows if row.get("host") and row["host"] in cluster_hosts
    }

    for row in vendor_rows:
        host = row.get("host")
        if not host or host not in cluster_hosts:
            continue

        existing = by_host.get(host)
        if existing is None:
            by_host[host] = dict(row)
            continue

        # A host reported by two managers keeps the more severe health.
        if HEALTH_RANK.get(row.get("health"), 9) < HEALTH_RANK.get(existing.get("health"), 9):
            by_host[host] = dict(row)

    excluded: list[str] = []

    for host in cluster_hosts:
        if host in by_host:
            continue

        if not is_physical_host(host, vendor_reported, assets):
            excluded.append(host)
            continue

        row = blank_row(host, None)
        row["health"] = "unmanaged"
        row["health_detail"] = "Not reported by any vendor manager"
        by_host[host] = row

    for host, row in by_host.items():
        asset = assets.get(host) or {}
        row["manufacturer"] = _clean(asset.get("manufacturer"))
        row["rack"] = _clean(asset.get("rack"))
        row["rack_place"] = _clean(asset.get("rack_place"))
        row["room"] = _clean(asset.get("room_name"))
        # Inventory fills gaps but never overrides an authoritative vendor answer.
        if not row.get("model"):
            row["model"] = _clean(asset.get("model_name"))
        if not row.get("serial"):
            row["serial"] = _clean(asset.get("serial_number"))

    rows = sorted(by_host.values(), key=lambda item: str(item.get("host") or ""))
    return rows, sorted(excluded)



def try_collect(label: str, key: str, collector: Any, summary: dict[str, Any]) -> list[dict[str, Any]]:
    try:
        print(f"Collecting {label} hardware state...")
        rows = collector()
        summary[key] = {"ok": True, "error": None, "count": len(rows)}
        return rows
    except Exception as exc:  # noqa: BLE001 - degradation is intentional
        print(f"WARNING {label} collection failed: {exc}")
        summary[key] = {"ok": False, "error": str(exc), "count": 0}
        return []


def write_snapshot(payload: dict[str, Any], out_dir: Path, target_host: str | None) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    if target_host:
        out_path = out_dir / f"hw_state_{target_host}_{utc_now_stamp()}.json"
    else:
        out_path = out_dir / f"hw_state_{utc_now_stamp()}.json"

    tmp_path = out_path.with_suffix(".json.tmp")
    with tmp_path.open("w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=2, sort_keys=True)
    tmp_path.replace(out_path)
    return out_path


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Collect hardware state from HPE OneView, Dell OpenManage and Lenovo XClarity"
    )
    parser.add_argument("--out-dir", type=Path, default=Path("./data/hw-state"))
    parser.add_argument("--host", default="", help="Optional short hostname/FQDN to refresh a single host")
    parser.add_argument("--dry-run", action="store_true", help="Print a summary without writing a snapshot")
    args = parser.parse_args()

    selected = configured_vendors()
    target_host = normalize_host(args.host)

    cluster_hosts, assets, host_source = resolve_cluster_hosts(target_host or None)
    if not cluster_hosts:
        raise RuntimeError("No cluster hosts available for hardware state collection")

    if inventory_enabled() and not assets:
        # Physical-vs-VM classification comes from Inventory. Without it only
        # vendor-reported hosts survive, so genuinely unmanaged hardware is temporarily missing rather than wrongly listed.
        print("WARNING Inventory unavailable: unmanaged-host detection is degraded this cycle")

    vendors: dict[str, Any] = {}
    vendor_rows: list[dict[str, Any]] = []
    if "HPE" in selected:
        vendor_rows.extend(
            try_collect("HPE OneView", "hpe", lambda: collect_hpe_state(target_host or None), vendors)
        )
    if "DELL" in selected:
        vendor_rows.extend(
            try_collect("Dell OpenManage", "dell", lambda: collect_dell_state(target_host or None), vendors)
        )
    if "LXCA" in selected:
        vendor_rows.extend(
            try_collect("Lenovo XClarity", "lenovo", lambda: collect_lenovo_state(target_host or None), vendors)
        )

    if not any(entry.get("ok") for entry in vendors.values()):
        raise RuntimeError("All vendor managers failed; refusing to write an empty snapshot")

    hosts, excluded = merge_rows(vendor_rows, cluster_hosts, assets)

    counts: dict[str, int] = {}
    for row in hosts:
        counts[row["health"]] = counts.get(row["health"], 0) + 1

    payload = {
        "version": SNAPSHOT_VERSION,
        "generated_at": utc_now_iso(),
        "host_source": host_source,
        "vendors": vendors,
        "counts": counts,
        "total": len(hosts),
        # Cluster entries dropped as non-physical (VMs). Recorded so the
        # exclusion stays auditable instead of silently shrinking the table.
        "excluded_non_physical": excluded,
        "hosts": hosts,
    }

    summary = " ".join(f"{key}={value}" for key, value in sorted(counts.items()))
    print(f"Cluster hosts={len(hosts)} source={host_source} {summary} excluded_vms={len(excluded)}")

    if args.dry_run:
        print("DRY_RUN no snapshot written")
        return 0

    out_path = write_snapshot(payload, args.out_dir, target_host or None)
    print(f"SNAPSHOT_FILE {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
