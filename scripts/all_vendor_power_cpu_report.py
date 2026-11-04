#!/usr/bin/env python3

from __future__ import annotations

import argparse
import csv
import http.cookiejar
import json
import os
import ssl
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib import request

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib.cluster_hosts import (  # noqa: E402
    collect_inventory_hosts,
    collect_manage_hosts,
    normalize_host,
)


HPE_BASE = os.getenv("HPE_BASE", "").rstrip("/")
DELL_BASE = os.getenv("DELL_BASE", "").rstrip("/")
LXCA_BASE = os.getenv("LXCA_BASE", "").rstrip("/")


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")


def latest_metric_value(samples: Any) -> Any:
    if not isinstance(samples, list) or not samples:
        return None
    first = samples[0]
    if isinstance(first, list) and len(first) > 1:
        return first[1]
    if isinstance(first, dict):
        return first.get("metricValue")
    return None


def require_env(var_name: str) -> str:
    value = os.getenv(var_name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {var_name}")
    return value


def collect_hpe_rows(target_host: str | None = None) -> list[dict[str, Any]]:
    user = require_env("HPE_USER")
    password = require_env("HPE_PASS")

    ctx = ssl._create_unverified_context() if os.getenv("VENDOR_INSECURE_SKIP_TLS_VERIFY", "").lower() == "true" else ssl.create_default_context()
    login = request.Request(
        HPE_BASE + "/rest/login-sessions",
        data=json.dumps({"userName": user, "password": password}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with request.urlopen(login, context=ctx, timeout=30) as resp:
        token = json.loads(resp.read().decode())["sessionID"]

    headers = {"auth": token, "X-API-Version": "8400"}
    req = request.Request(HPE_BASE + "/rest/server-hardware?start=0&count=500", headers=headers)
    with request.urlopen(req, context=ctx, timeout=60) as resp:
        members = json.loads(resp.read().decode()).get("members", [])

    if target_host:
        members = [m for m in members if normalize_host(str(m.get("name") or "")) == target_host]

    def fetch_one(member: dict[str, Any]) -> dict[str, Any]:
        out = {
            "vendor": "HPE",
            "host": member.get("name"),
            "avg_power_w": None,
        }
        try:
            util_req = request.Request(HPE_BASE + member.get("uri", "") + "/utilization", headers=headers)
            with request.urlopen(util_req, context=ctx, timeout=40) as resp:
                util = json.loads(resp.read().decode())
            metrics = {x.get("metricName"): x.get("metricSamples") for x in util.get("metricList", [])}
            out["avg_power_w"] = latest_metric_value(metrics.get("AveragePower"))
        except Exception:
            pass
        return out

    rows: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=16) as ex:
        futures = [ex.submit(fetch_one, member) for member in members]
        for future in as_completed(futures):
            rows.append(future.result())
    return rows


def collect_dell_rows(target_host: str | None = None) -> list[dict[str, Any]]:
    user = require_env("DELL_USER")
    password = require_env("DELL_PASS")

    ctx = ssl._create_unverified_context() if os.getenv("VENDOR_INSECURE_SKIP_TLS_VERIFY", "").lower() == "true" else ssl.create_default_context()
    login = request.Request(
        DELL_BASE + "/api/SessionService/Sessions",
        data=json.dumps({"UserName": user, "Password": password, "SessionType": "API"}).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with request.urlopen(login, context=ctx, timeout=30) as resp:
        token = resp.headers.get("X-Auth-Token")

    headers = {"X-Auth-Token": token}
    req = request.Request(DELL_BASE + "/api/DeviceService/Devices?$top=500", headers=headers)
    with request.urlopen(req, context=ctx, timeout=60) as resp:
        devices = json.loads(resp.read().decode()).get("value", [])

    if target_host:
        devices = [
            d for d in devices
            if normalize_host(str(d.get("DeviceName") or d.get("Identifier") or "")) == target_host
        ]

    def dell_report_power_map() -> dict[str, float]:
        out: dict[str, tuple[str, float]] = {}
        run_req = request.Request(
            DELL_BASE + "/api/ReportService/Actions/ReportService.RunReport",
            data=json.dumps({"ReportDefId": 2002}).encode(),
            headers={"X-Auth-Token": token, "Content-Type": "application/json"},
            method="POST",
        )
        try:
            with request.urlopen(run_req, context=ctx, timeout=120):
                pass
            rows_req = request.Request(
                DELL_BASE + "/api/ReportService/ReportDefs(2002)/ReportResults/ResultRows",
                headers={"X-Auth-Token": token},
            )
            with request.urlopen(rows_req, context=ctx, timeout=120) as resp:
                rows = json.loads(resp.read().decode()).get("value", [])
            for item in rows:
                vals = item.get("Values")
                if not isinstance(vals, list) or len(vals) < 32:
                    continue
                host = str(vals[0] or "").strip()
                avg_power = str(vals[6] or "").strip()
                date_added = str(vals[31] or "").strip()
                key = normalize_host(host)
                if not key or not avg_power:
                    continue
                try:
                    pval = float(avg_power)
                except ValueError:
                    continue
                prev = out.get(key)
                if prev is None or date_added > prev[0]:
                    out[key] = (date_added, pval)
        except Exception:
            return {}
        return {k: v[1] for k, v in out.items()}

    power_from_report = {} if target_host else dell_report_power_map()

    def fetch_one(device: dict[str, Any]) -> dict[str, Any]:
        device_id = device.get("Id")
        out = {
            "vendor": "Dell",
            "host": device.get("DeviceName") or device.get("Identifier") or f"device-{device_id}",
            "avg_power_w": None,
        }
        try:
            power_req = request.Request(DELL_BASE + f"/api/DeviceService/Devices({device_id})/Power", headers=headers)
            with request.urlopen(power_req, context=ctx, timeout=40) as resp:
                power = json.loads(resp.read().decode())
            out["avg_power_w"] = float(power.get("avgPower")) if power.get("avgPower") not in (None, "") else None
            if power.get("power") not in (None, "") and out["avg_power_w"] is None:
                out["avg_power_w"] = float(power.get("power"))
        except Exception:
            pass

        if out["avg_power_w"] is None:
            key = normalize_host(str(out.get("host") or ""))
            if key in power_from_report:
                out["avg_power_w"] = power_from_report[key]
        return out

    rows: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=16) as ex:
        futures = [ex.submit(fetch_one, device) for device in devices]
        for future in as_completed(futures):
            rows.append(future.result())
    return rows


def collect_lenovo_rows(target_host: str | None = None) -> list[dict[str, Any]]:
    user = require_env("LXCA_USER")
    password = require_env("LXCA_PASS")

    ctx = ssl._create_unverified_context() if os.getenv("VENDOR_INSECURE_SKIP_TLS_VERIFY", "").lower() == "true" else ssl.create_default_context()
    jar = http.cookiejar.CookieJar()
    opener = request.build_opener(request.HTTPCookieProcessor(jar), request.HTTPSHandler(context=ctx))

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
        metrics_req = request.Request(LXCA_BASE + "/metrics_service/metrics/servers", headers=headers)
        with opener.open(metrics_req, timeout=120) as resp:
            metrics = json.loads(resp.read().decode()).get("results", [])

        rows: list[dict[str, Any]] = []
        for item in metrics:
            host_name = item.get("Name") or item.get("name") or item.get("uuid")
            if target_host and normalize_host(str(host_name or "")) != target_host:
                continue
            em = item.get("energyMetrics", {})
            rows.append(
                {
                    "vendor": "Lenovo",
                    "host": host_name,
                    "avg_power_w": latest_metric_value(em.get("averageConsumedWatts")),
                }
            )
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


def write_report(rows: list[dict[str, Any]], out_dir: Path, target_host: str | None = None) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    if target_host:
        out_path = out_dir / f"all_vendor_power_cpu_report_host_{target_host}_{utc_now()}.csv"
    else:
        out_path = out_dir / f"all_vendor_power_cpu_report_{utc_now()}.csv"
    rows_sorted = sorted(rows, key=lambda r: str(r.get("host", "")))
    with out_path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=["host", "power_w"])
        writer.writeheader()
        for row in rows_sorted:
            writer.writerow(
                {
                    "host": normalize_host(str(row.get("host") or "")),
                    "power_w": row.get("avg_power_w"),
                }
            )
    return out_path


def merge_cluster_rows(vendor_rows: list[dict[str, Any]], cluster_hosts: set[str]) -> list[dict[str, Any]]:
    by_host: dict[str, dict[str, Any]] = {}
    for row in vendor_rows:
        host = normalize_host(str(row.get("host") or ""))
        if host not in cluster_hosts:
            continue

        existing = by_host.get(host)
        if existing is None:
            by_host[host] = {"host": host, "avg_power_w": row.get("avg_power_w")}
            continue

        if existing.get("avg_power_w") is None and row.get("avg_power_w") is not None:
            existing["avg_power_w"] = row.get("avg_power_w")

    for host in cluster_hosts:
        if host not in by_host:
            by_host[host] = {"host": host, "avg_power_w": None}

    return sorted(by_host.values(), key=lambda x: str(x.get("host", "")))


def try_collect(label: str, collector: Any) -> list[dict[str, Any]]:
    try:
        print(f"Collecting {label} metrics...")
        return collector()
    except Exception as exc:
        print(f"WARNING {label} collection failed: {exc}")
        return []


def main() -> int:
    parser = argparse.ArgumentParser(description="Collect power report from HPE, Dell, and Lenovo")
    parser.add_argument("--out-dir", type=Path, default=Path("./data/power-reports"))
    parser.add_argument("--host", default="", help="Optional short hostname/FQDN to refresh a single host")
    args = parser.parse_args()

    target_host = normalize_host(args.host)
    cluster_hosts: set[str] = set()

    try:
        cluster_hosts = collect_inventory_hosts(target_host or None)
    except Exception as exc:
        print(f"WARNING Inventory host source unavailable: {exc}")

    if not cluster_hosts:
        cluster_hosts = collect_manage_hosts(target_host or None)

    if not cluster_hosts:
        raise RuntimeError("No cluster hosts available for report generation")

    vendor_rows: list[dict[str, Any]] = []
    vendor_rows.extend(try_collect("HPE OneView", lambda: collect_hpe_rows(target_host or None)))
    vendor_rows.extend(try_collect("Dell OpenManage", lambda: collect_dell_rows(target_host or None)))
    vendor_rows.extend(try_collect("Lenovo XClarity", lambda: collect_lenovo_rows(target_host or None)))

    if not vendor_rows and not target_host:
        raise RuntimeError("No vendor power data could be collected")

    if vendor_rows and not target_host:
        for row in vendor_rows:
            key = normalize_host(str(row.get("host") or ""))
            if key:
                cluster_hosts.add(key)

    merged = merge_cluster_rows(vendor_rows, cluster_hosts)
    out_path = write_report(merged, args.out_dir, target_host or None)
    power_hosts = sum(1 for row in merged if isinstance(row.get("avg_power_w"), (int, float)))
    print(f"Cluster hosts={len(merged)} power_hosts={power_hosts}")
    print(f"REPORT_FILE {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
