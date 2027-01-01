import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from core import adapters, collector, host
from core.config import load

MARKER = "PRIVATE_FIXTURE_MARKER"


def settings():
    cfg = load("examples/server.toml")
    cfg["widgets"]["storage"] = False
    return host.settings(cfg)


class Privacy(unittest.TestCase):
    def test_sample_contract(self):
        with tempfile.TemporaryDirectory() as td:
            monitor = collector.Collector(settings(), Path(td))
            with (
                patch.object(host.Path, "read_text", return_value=""),
                patch.object(
                    collector, "memory", side_effect=[dict(total=128, used=n) for n in range(40)]
                ),
            ):
                for _ in range(40):
                    monitor.sample()
            data = monitor.snapshot()
            self.assertEqual(set(data), {"version", "generated", "sources"})
            self.assertEqual(data["sources"]["memory"]["value"]["samples"], list(range(4, 40)))
            for key, source in data["sources"].items():
                self.assertEqual(set(source), {"value", "last", "status"})
                if key in ["plex", "transmission", "torrents"]:
                    self.assertEqual(source, dict(status="unconfigured", last=None, value=None))
            collector.publish(Path(td), data)
            self.assertEqual(json.loads((Path(td) / "snapshot.json").read_bytes()), data)
            self.assertEqual(len(list(Path(td).iterdir())), 1)

    def test_torrent_and_playback_projection(self):
        item = {
            "title": MARKER,
            "Player": {"state": "playing", "address": MARKER},
            "Session": {"id": MARKER},
            "Media": [{"Part": [{"file": MARKER, "decision": "transcode"}]}],
            "type": "track",
        }
        result = adapters.plex_data({"MediaContainer": {"size": 1, "Metadata": [item]}})
        self.assertEqual(
            result, dict(playing=1, music=1, transcoding=1, other=0, paused=0, buffering=0, video=0)
        )
        result = adapters.counts({"torrents": [{"status": 6, "name": MARKER, "hash": MARKER}]})
        self.assertNotIn(MARKER, json.dumps(result))

    def test_expired_worker_does_not_duplicate(self):
        wait = threading.Event()
        s = collector.Source(10, lambda: wait.wait(2))
        start = time.monotonic()
        s.poll(start, 0)
        first = s.worker
        s.poll(start + 5, 5)
        self.assertEqual(s.status, "unavailable")
        self.assertGreaterEqual(s.next, start + 19)
        s.poll(start + 12, 12)
        self.assertIs(s.worker, first)
        wait.set()
        first.join()
        s.poll(start + 15, 15)
        self.assertIsNone(s.value)

    def test_failed_auth_no_retries(self):
        with patch.object(adapters, "exchange", return_value=(403, None, None)) as req:
            s = collector.Source(10, lambda: adapters.plex(MARKER.encode()))
            s.poll(0, 0)
            s.worker.join()
            s.poll(1, 1)
            s.poll(86400, 86400)
            self.assertEqual(req.call_count, 1)
            self.assertIsNone(s.value)

    def test_changed_endpoint_invalidates_credential(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            api = {"port": 32400}
            (root / "app_plex").write_bytes(b'{"port":32400}\n' + MARKER.encode())
            self.assertTrue(collector.credential(root, "plex", api))
            self.assertIsNone(collector.credential(root, "plex", {"port": 18080}))
