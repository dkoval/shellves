"""Filesystem rehearsal. No privileged operations or network in the test process."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from core import collector, native
from core.config import load, ConfigError


class InstallTests(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.env = native.Layout(Path(td.name))
        for p in (self.env.site, self.env.unit, self.env.base):
            p.parent.mkdir(parents=True, exist_ok=True)
        for name in ["command", "preflight", "verify_effective", "wait_snapshot"]:
            m = patch.object(native, name)
            self.addCleanup(m.stop)
            setattr(self, name, m.start())
        self.cfg = load("examples/static.toml")
        self.cfg["widgets"]["storage"] = False

    def test_service_and_web_server_use_the_same_snapshot(self):
        layout = native.Layout()
        self.assertEqual(layout.snapshot, collector.RUNTIME / "snapshot.json")
        unit = (Path("deploy") / native.UNIT).read_text()
        self.assertIn(f"RuntimeDirectory={collector.RUNTIME.name}\n", unit)
        self.assertIn(f"LoadCredential=app:{layout.secrets}\n", unit)
        self.assertIn(f"{layout.current}/core/daemon.py", unit)
        config = native.site_config(load("examples/server.toml"), "/srv/test")
        self.assertIn(f"alias {layout.snapshot};", config)

    def test_roundtrip(self):
        native.install(self.cfg, self.env)
        original = self.env.current.readlink()
        self.assertTrue((original / "www" / "index.html").exists())
        self.assertFalse(self.env.unit.exists())
        self.cfg["enabled"] = True
        self.cfg["title"] = "New name"
        native.install(self.cfg, self.env)
        replacement = self.env.current.readlink()
        self.assertTrue(self.env.unit.exists())
        self.assertNotEqual(original, replacement)
        self.assertNotIn("credentials", str(list((replacement / "www").iterdir())))
        native.rollback(self.env)
        self.assertEqual(self.env.current.readlink(), original)
        self.assertFalse(self.env.unit.exists())
        native.uninstall(self.env)
        self.assertFalse(self.env.site.exists())
        self.assertFalse(self.env.current.exists())

    def test_failure_restores_old_release(self):
        native.install(self.cfg, self.env)
        old = self.env.current.readlink()
        self.verify_effective.side_effect = [ConfigError("failed smoke"), None]
        with self.assertRaises(ConfigError):
            native.install(self.cfg, self.env)
        self.assertEqual(self.env.current.readlink(), old)
        self.assertEqual(self.env.site.readlink(), old / "site.conf")

    def test_no_overwrites(self):
        self.env.site.write_text("another site")
        with self.assertRaises(ConfigError):
            native.install(self.cfg, self.env)
        self.assertEqual(self.env.site.read_text(), "another site")
