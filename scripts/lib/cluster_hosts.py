#!/usr/bin/env python3
"""Resolve LSF membership through the local API and optional asset data
through a separate Inventory lookup. Neither API should inherit a vendor
appliance TLS exception.
"""

from __future__ import annotations

import json
import os
import ssl
from typing import Any, Iterable
from urllib import parse, request

# BMC hostname suffix; override with BMC_HOST_SUFFIX when your BMCs use another one.
BMC_SUFFIX = os.environ.get("BMC_HOST_SUFFIX", "-ilo")


# MANAGE_BASE is the pre-0.0.7-alpha.4 name
MANAGE_BASE = (os.getenv("LSF_WEBMANAGE_URL") or os.getenv("MANAGE_BASE", "")).rstrip("/")
INVENTORY_BASE = (
    os.getenv("INVENTORY_BASE")
    or os.getenv("INVENTORY_BASE_URL")
    or ""
).rstrip("/")

# Raw Inventory columns mirrored from mapInventoryContext() in
# src/server/utils/inventoryClient.js.
INVENTORY_ASSET_FIELDS = (
    "manufacturer",
    "model_name",
    "serial_number",
    "rack",
    "rack_place",
    "room_name",
    "host_class",
    "status",
    "last_seen",
)


def normalize_host(host: str) -> str:
    """Reduce a hostname/FQDN to its short form, stripping the BMC suffix.

    Mirrors ``normalizePowerUsageHostname`` in
    ``src/server/utils/powerUsageStore.js`` so keys line up with LSF hostnames.
    """
    base = (host or "").strip().lower().split(".")[0]
    if BMC_SUFFIX and base.endswith(BMC_SUFFIX):
        base = base[: -len(BMC_SUFFIX)]
    return base


def vendor_ssl_context() -> ssl.SSLContext:
    """Verify vendor certificates unless explicitly disabled for staging."""
    if os.getenv("VENDOR_INSECURE_SKIP_TLS_VERIFY", "").lower() == "true":
        return ssl._create_unverified_context()
    return ssl.create_default_context()


def _int_env(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _inventory_timeout() -> int:
    seconds = _int_env("INVENTORY_TIMEOUT_SECONDS", 0)
    if seconds:
        return seconds
    millis = _int_env("INVENTORY_TIMEOUT_MS", 0)
    if millis:
        return max(1, millis // 1000)
    return 15


def _inventory_headers() -> dict[str, str]:
    headers = {"Accept": "application/json"}

    token = os.getenv("INVENTORY_INTEGRATION_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"

    # Explicit overrides still win if provided.
    name = os.getenv("INVENTORY_AUTH_HEADER_NAME", "").strip()
    value = os.getenv("INVENTORY_AUTH_HEADER_VALUE", "").strip()
    if name and value:
        headers[name] = value

    cookie = os.getenv("INVENTORY_AUTH_COOKIE", "").strip()
    if cookie:
        headers["Cookie"] = cookie

    return headers


def _chunks(items: list[str], size: int) -> Iterable[list[str]]:
    for start in range(0, len(items), size):
        yield items[start:start + size]


def collect_manage_hosts(target_host: str | None = None) -> set[str]:
    """Cluster host names according to LSF-WebManage / LSF."""
    if target_host:
        return {target_host}

    if not MANAGE_BASE:
        raise RuntimeError("LSF_WEBMANAGE_URL is not configured")

    ctx = ssl.create_default_context()
    hosts_req = request.Request(
        MANAGE_BASE + "/api/check-hosts",
        headers={"x-client-type": "tui", "x-client-token": os.getenv("TUI_CLIENT_TOKEN", "")},
    )
    with request.urlopen(hosts_req, context=ctx, timeout=60) as resp:
        rows = json.loads(resp.read().decode())

    cluster_hosts: set[str] = set()
    for row in rows if isinstance(rows, list) else []:
        key = normalize_host(str(row.get("hostname") or ""))
        if key:
            cluster_hosts.add(key)
    return cluster_hosts


def configured_vendors() -> set[str]:
    """Use only complete credential sets. A blank base URL disables that vendor."""
    selected = {
        prefix for prefix in ("HPE", "DELL", "LXCA")
        if all(os.getenv(f"{prefix}_{key}", "").strip() for key in ("BASE", "USER", "PASS"))
    }
    if not selected:
        raise RuntimeError("Configure BASE, USER and PASS for at least one of HPE, DELL or LXCA")
    return selected


def inventory_enabled() -> bool:
    return os.getenv("INVENTORY_ENABLED", "").lower() == "true"


def fetch_inventory_assets(hosts: Iterable[str]) -> dict[str, dict[str, Any]]:
    """Look up asset metadata for ``hosts``, indexed by short hostname.

    Never raises: partial or empty results are returned if Inventory is
    unavailable, since enrichment is additive and must not break collection.
    """
    if not inventory_enabled():
        return {}

    wanted = sorted({normalize_host(host) for host in hosts if normalize_host(host)})
    if not wanted:
        return {}

    token_configured = bool(
        os.getenv("INVENTORY_INTEGRATION_TOKEN", "").strip()
        or os.getenv("INVENTORY_AUTH_HEADER_VALUE", "").strip()
        or os.getenv("INVENTORY_AUTH_COOKIE", "").strip()
    )
    if not token_configured:
        print("WARNING Inventory enrichment skipped: no INVENTORY_INTEGRATION_TOKEN configured")
        return {}

    if not INVENTORY_BASE:
        print("WARNING Inventory enrichment skipped: no INVENTORY_BASE_URL configured")
        return {}

    headers = _inventory_headers()
    timeout = _inventory_timeout()
    batch_size = max(1, _int_env("INVENTORY_BATCH_SIZE", 150))
    ctx = ssl.create_default_context()

    assets: dict[str, dict[str, Any]] = {}
    failures = 0

    for batch in _chunks(wanted, batch_size):
        query = parse.urlencode({"hostnames": ",".join(batch), "lifecycle": "all"})
        url = f"{INVENTORY_BASE}/api/integration/hosts?{query}"
        try:
            req = request.Request(url, headers=headers)
            with request.urlopen(req, context=ctx, timeout=timeout) as resp:
                payload = json.loads(resp.read().decode())
        except Exception as exc:  # noqa: BLE001 - enrichment is best effort
            failures += 1
            if failures == 1:
                print(f"WARNING Inventory enrichment batch failed: {exc}")
            continue

        rows = payload.get("rows") if isinstance(payload, dict) else None
        if not isinstance(rows, list):
            continue

        for row in rows:
            if not isinstance(row, dict):
                continue
            key = normalize_host(
                str(row.get("query_hostname") or row.get("short_hostname") or row.get("hostname") or "")
            )
            if not key:
                continue
            assets[key] = {field: row.get(field) for field in INVENTORY_ASSET_FIELDS}

    if failures:
        print(f"WARNING Inventory enrichment incomplete: {failures} batch(es) failed")

    return assets


def resolve_cluster_hosts(
    target_host: str | None = None,
) -> tuple[set[str], dict[str, dict[str, Any]], str]:
    """Resolve cluster membership plus Inventory asset enrichment.

    Returns ``(hosts, asset_map, source)``. Never raises; an empty host set is
    returned if the cluster host source is unavailable.
    """
    if target_host:
        return {target_host}, fetch_inventory_assets([target_host]), "target"

    try:
        hosts = collect_manage_hosts()
    except Exception as exc:  # noqa: BLE001 - caller decides how to handle empty
        print(f"WARNING LSF-WebManage host source unavailable: {exc}")
        return set(), {}, "none"

    return hosts, fetch_inventory_assets(hosts), "manage"
