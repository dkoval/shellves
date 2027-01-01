from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from core import host, collector
from core.config import load, ConfigError


class GenericHost(unittest.TestCase):
    def config(self):
        return load("examples/server.toml")

    def test_partial_privacy(self):
        cfg = self.config()
        cfg["widgets"].update(cpu=False, network=False, apps=False, storage=False)
        settings = host.settings(cfg)
        self.assertEqual(settings["keys"], ["memory", "uptime"])
        self.assertEqual(settings["volumes"], {})
        self.assertEqual(settings["apis"], {})
        with tempfile.TemporaryDirectory() as td:
            daemon = collector.Collector(settings, Path(td))
            daemon.sample()
            self.assertEqual(set(daemon.snapshot()["sources"]), {"memory", "uptime"})

    def test_discovery_rejects_missing_or_shared(self):
        cfg = self.config()
        entry = dict(cfg["volumes"][0], id="vol2", mount="/mnt/mirror")
        cfg["volumes"].append(entry)
        with patch.object(host, "mounts", return_value=[]), self.assertRaises(ConfigError):
            host.settings(cfg)
        root = {"uuid": "one", "mount": "/", "type": "ext4", "device": "8:3"}
        with (
            patch.object(host, "mounts", return_value=[root, dict(root, mount="/mnt/mirror")]),
            self.assertRaises(ConfigError),
        ):
            host.settings(cfg)

    def test_handles_extra_drives_and_rates(self):
        cfg = self.config()
        cfg.update(host_seconds=10, app_seconds=30, storage_seconds=120)
        cfg["volumes"] = [
            dict(cfg["volumes"][0], mount=f"/mnt/{i}", id=f"vol{i}") for i in range(1, 6)
        ]
        mounts = [
            dict(uuid=str(i), mount=f"/mnt/{i}", type="xfs", device=f"8:{i}") for i in range(1, 6)
        ]
        with patch.object(host, "mounts", return_value=mounts), tempfile.TemporaryDirectory() as td:
            daemon = collector.Collector(host.settings(cfg), Path(td))
            self.assertEqual(daemon.sources["vol5"].interval, 120)
            self.assertEqual(daemon.sources["transmission"].interval, 30)
            self.assertEqual(daemon.history.maxlen, 18)
            self.assertEqual(daemon.sources["plex"].status, "unconfigured")

    def test_never_substitute_parent(self):
        with (
            patch.object(host, "mounts", return_value=[]),
            patch.object(host.os, "statvfs") as stat,
        ):
            with self.assertRaises(OSError):
                host.volume({"uuid": "gone", "mount": "/mnt/example", "type": "ext4"}, 5, 25)
            stat.assert_not_called()
