"""Exercise the bundled collectors without network or vendor dependencies."""
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from contextlib import ExitStack, redirect_stdout
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import all_vendor_power_cpu_report as power
import hw_state_report as hardware
from lib import cluster_hosts


class CollectorTests(unittest.TestCase):
    def test_inventory_disabled_with_existing_credentials(self):
        with patch.dict(os.environ, {"INVENTORY_ENABLED": "false", "INVENTORY_INTEGRATION_TOKEN": "unused"}), \
                patch.object(cluster_hosts, "INVENTORY_BASE", "https://inventory.example.org"), \
                patch.object(cluster_hosts.request, "urlopen") as lookup:
            self.assertEqual(cluster_hosts.fetch_inventory_assets(["node001"]), {})
            lookup.assert_not_called()

    def test_no_complete_vendor_stops_before_cluster_lookup(self):
        with patch.dict(os.environ, {"DELL_BASE": "https://ome.example.org"}, clear=True), \
                patch.object(sys, "argv", ["collector"]), patch.object(cluster_hosts.request, "urlopen") as lookup:
            for module in (hardware, power):
                with self.assertRaisesRegex(RuntimeError, "at least one"):
                    module.main()
            lookup.assert_not_called()

    def test_single_vendor_without_inventory(self):
        names = {"HPE": "hpe", "DELL": "dell", "LXCA": "lenovo"}
        for prefix, vendor in names.items():
            for module, suffix in ((hardware, "state"), (power, "rows")):
                with self.subTest(vendor=vendor, report=suffix), ExitStack() as stack:
                    directory = stack.enter_context(tempfile.TemporaryDirectory())
                    env = {f"{prefix}_{key}": "configured" for key in ("USER", "PASS", "BASE")}
                    stack.enter_context(patch.dict(os.environ, env, clear=True))
                    stack.enter_context(patch.object(sys, "argv", ["collector", "--out-dir", directory, "--host", "node001"]))
                    output = stack.enter_context(redirect_stdout(io.StringIO()))
                    calls = {
                        name: stack.enter_context(patch.object(module, f"collect_{name}_{suffix}", return_value=[]))
                        for name in names.values()
                    }
                    self.assertEqual(module.main(), 0)
                    self.assertEqual([key for key, mock in calls.items() if mock.called], [vendor])
                    self.assertNotIn("WARNING", output.getvalue())
                    if module is hardware:
                        snapshot = json.loads(next(Path(directory).glob("*.json")).read_text())
                        self.assertEqual(list(snapshot["vendors"]), [vendor])
