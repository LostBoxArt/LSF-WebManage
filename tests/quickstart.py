"""Run after npm ci and npm run build in a disposable Linux or macOS checkout."""
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess
import tempfile
import time
from urllib import error, request


def exercise(directory, password, cached):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    env = dict(PATH=os.environ["PATH"], HOME=str(directory), PORT=str(port),
               DATA_DIR=str(directory), LOG_DIR=str(directory / "logs"), SESSION_DB_DIR=str(directory))
    if cached:
        client_config = directory / 'cli.json'
        client_config.write_text(json.dumps({"apiEndpoint": base + "/api/execute"}))
        env.update(LSF_WEBMANAGE_CONFIG=str(client_config), TUI_CLIENT_TOKEN=secrets.token_hex(24))
        env.update(HW_STATE_ENABLED="true", POWER_REPORT_ENABLED="true",
                   HW_STATE_REPORT_DIR=str(directory), POWER_REPORT_DIR=str(directory))
        (directory / "hw_state_20260101_001500.json").write_text(
            json.dumps({"hosts": [{"host": "node001", "health": "ok"}]}))
        (directory / "all_vendor_power_cpu_report_20260101_001500.csv").write_text(
            "host,power_w\nnode001,315.5\n")

    browser = request.build_opener(request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def api(path, body=None, expected=200):
        payload = json.dumps(body).encode() if body is not None else None
        req = request.Request(base + "/api/" + path, payload, {"Content-Type": "application/json"})
        try:
            response = browser.open(req, timeout=10)
        except error.HTTPError as exc:
            response = exc
        with response:
            assert response.status == expected, (path, response.status, expected)
            return json.load(response)

    process = subprocess.Popen(["npm", "start"], env=env, start_new_session=True,
                               stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT)
    try:
        for _ in range(120):
            if process.poll() is not None:
                raise RuntimeError("npm start exited before the health check")
            try:
                assert api("health")["version"] == json.loads(Path("package.json").read_text())["version"]
                break
            except error.URLError:
                time.sleep(0.1)
        else:
            raise TimeoutError("Server did not start")
        with browser.open(base, timeout=5) as response:
            assert b"<html" in response.read()
        api("features", expected=401)
        assert api("auth/login", {"username": "admin", "password": password})["success"]
        assert api("auth/check")["isLocalAdmin"]
        flags = api("features")
        assert all(isinstance(value, bool) for value in flags.values())
        assert {key for key, value in flags.items() if value} == ({"hardware", "power"} if cached else set())
        api("execute", {"command": "manage_gpfs show_health"}, 503)
        api("check-gpu", expected=503)
        api("hw-state/refresh", {}, 503)
        api("power-usage/node001/refresh", {}, 503)
        if cached:
            cli = ["node", "TUI/bin/manage-cli.js", "monitoring", "status"]
            status = json.loads(subprocess.check_output(cli + ["--format", "json"], env=env, timeout=20))
            assert status["sessions"] == []
            assert status["availabilityMonitor"]["interval"] == 300000
            assert b"Maintenance sessions: 0" in subprocess.check_output(cli, env=env, timeout=20)
            assert api("hw-state")["summary"]["ok"] == 1
            assert api("power-usage/node001")["power_w"] == 315.5
        else:
            assert not api("hw-state")["enabled"]
            api("power-usage", expected=503)
        api("auth/logout", {})
        api("features", expected=401)
        print("Passed", "read-only reports" if cached else "LSF-only defaults")
    finally:
        if process.poll() is None:
            os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=10)


if __name__ == "__main__":
    os.umask(0o077)
    config = Path(".env")
    password = secrets.token_hex(24)
    with config.open("x") as stream:
        stream.write(Path(".env.example").read_text())
        stream.write(f"\nSESSION_SECRET={secrets.token_hex(32)}\n")
    try:
        subprocess.run(["npm", "run", "setup-admin"], input=password + "\n", text=True, check=True)
        for read_only in (False, True):
            with tempfile.TemporaryDirectory() as tmp:
                exercise(Path(tmp), password, read_only)
    finally:
        config.unlink()
