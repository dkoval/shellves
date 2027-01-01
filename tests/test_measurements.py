import os
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch
from core import host, adapters as t, collector

PRIVATE = "PRIVATE_FIXTURE_MARKER"


def reply(result, i=1):
    return {"jsonrpc": "2.0", "id": i, "result": result}


STATS = {
    "download_speed": 0,
    "upload_speed": 234,
    "current_stats": {"downloaded_bytes": 345, "uploaded_bytes": 456, "other": PRIVATE},
    "extra": PRIVATE,
}


class Measurements(unittest.TestCase):
    def test_cpu(self):
        a = host.cpu_row("cpu 10 5 5 60 10 2 3 5 2 1")
        b = host.cpu_row("cpu 20 10 10 120 20 4 6 10 9 2")
        self.assertEqual(host.busy(a, b, 5), 30)
        for prev, now, dt in [(None, b, 5), (a, a, 5), (b, a, 5), (a, b, 0)]:
            self.assertIsNone(host.busy(prev, now, dt))
        self.assertIsNone(host.busy(a, [0] + list(b[1:]), 5))

    def test_network_memory(self):
        self.assertEqual(host.rates([100, 300], [160, 325], 2), {"rx": 240, "tx": 100})
        for before, dt in [([999, 300], 2), ([1, 1], 0), (None, 5)]:
            self.assertIsNone(host.rates(before, [110, 305], dt))
        self.assertEqual(
            host.memory("MemAvailable: 70 kB\nMemTotal: 100 kB"), {"total": 102400, "used": 30720}
        )

    def test_storage(self):
        f = SimpleNamespace(f_frsize=1024, f_blocks=100, f_bfree=20, f_bavail=11)
        self.assertEqual(
            host.space(f, 5, 0), {"total": 102400, "used": 81920, "available": 11264, "low": False}
        )
        self.assertTrue(host.space(f, 15, 0)["low"])
        self.assertTrue(host.space(f, 0, 1)["low"])
        with patch.object(host, "mounts", return_value=[]), patch.object(os, "statvfs") as stat:
            with self.assertRaises(OSError):
                host.volume({"uuid": "gone", "mount": "/mnt/absent"}, 5, 0)
            stat.assert_not_called()
        a = {"uuid": "one", "mount": "/", "type": "ext4"}
        b = {"uuid": "two", "mount": "/mnt/b", "type": "exfat"}
        self.assertEqual(len(host.unique([a, b, dict(b, mount="/mnt/c")])), 2)

    def test_plex(self):
        def item(state, decision):
            return {
                "title": PRIVATE,
                "User": {"title": PRIVATE},
                "Player": {"state": state},
                "type": "movie",
                "TranscodeSession": {"videoDecision": decision, "audioDecision": decision},
            }

        self.assertEqual(t.plex_data({"MediaContainer": {"size": 0}})["playing"], 0)
        data = [
            item("playing", "transcode"),
            item("paused", "transcode"),
            item("buffering", "transcode"),
            item("playing", "copy"),
        ]
        out = t.plex_data({"MediaContainer": {"size": 4, "Metadata": data}})
        self.assertEqual(
            [out[x] for x in ("playing", "transcoding", "paused", "buffering")], [2, 1, 1, 1]
        )
        self.assertNotIn(PRIVATE, json.dumps(out))
        del data[-1]["TranscodeSession"]
        self.assertIsNone(
            t.plex_data({"MediaContainer": {"size": 4, "Metadata": data}})["transcoding"]
        )
        with self.assertRaises(ValueError):
            t.plex_data({"MediaContainer": {"size": 1}})

    def test_transmission(self):
        self.assertEqual(t.stats(STATS), {"down": 0, "up": 234, "received": 345, "sent": 456})
        self.assertEqual(t.counts({"torrents": []})["seeding"], 0)
        rows = [{"status": s, "name": PRIVATE} for s in (0, 1, 2, 3, 4, 5, 6, 6)]
        self.assertEqual(
            t.counts({"torrents": rows}),
            {"downloading": 1, "seeding": 2, "queued": 3, "stopped": 1, "checking": 1},
        )
        for bad in [-1, False, "3", None, float("nan")]:
            with self.assertRaises(ValueError):
                t.stats(dict(STATS, download_speed=bad))

    @patch.object(t, "exchange")
    def test_handshake(self, send):
        c = t.Transmission(b"fixture")
        send.side_effect = [(409, "sample", None), (200, None, reply(STATS))]
        self.assertEqual(c.stats()["sent"], 456)
        self.assertEqual(send.call_count, 2)
        self.assertEqual(send.call_args.args[2]["X-Transmission-Session-Id"], "sample")
        send.reset_mock()
        send.side_effect = [(409, "another", None)] * 2
        with self.assertRaises(ValueError):
            c.stats()
        self.assertEqual(send.call_count, 2)

    @patch.object(t, "exchange")
    def test_rpc_errors(self, send):
        for body in [
            dict(reply(STATS), error={"message": PRIVATE}),
            reply(STATS, 2),
            reply(None),
            {},
            dict(reply(STATS), jsonrpc="1.0"),
        ]:
            send.return_value = (200, None, body)
            with self.assertRaises((ValueError, TypeError)):
                t.Transmission(b"x").stats()
        for code in (401, 403):
            send.return_value = (code, None, None)
            c = t.Transmission(b"test")
            send.reset_mock()
            for fn in (c.stats, c.counts):
                with self.assertRaises(t.AuthError):
                    fn()
            self.assertEqual(send.call_count, 1)

    @patch("http.client.HTTPConnection")
    def test_bounded_http(self, conn):
        r = conn.return_value.getresponse.return_value
        r.status = 200
        r.getheader.return_value = None
        for response in (b"invalid", b"a" * (t.MAX_BODY + 1)):
            r.read.return_value = response
            with self.assertRaises(ValueError):
                t.exchange(32400, "/status/sessions", {})
        r.read.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            t.exchange(32400, "/status/sessions", {})
        r.status = 302
        self.assertEqual(t.exchange(32400, "/status/sessions", {})[0], 302)

    def test_failure_retains_only_timestamp(self):
        s = collector.Source(10, lambda: {})
        s.complete(12, {"down": 0})
        s.fail(13, False)
        self.assertEqual(s.public(), {"last": 12, "value": None, "status": "stale"})
        s.fail(14, True)
        self.assertEqual(s.next, float("inf"))

    @patch("http.client.HTTPConnection")
    def test_no_other_operations(self, connection):
        for path, body in [
            ("/admin", None),
            ("/transmission/rpc", {"method": "session_set"}),
            ("/rpc", {"method": "torrent_get", "params": {"fields": ["name"]}}),
        ]:
            with self.assertRaises(ValueError):
                t.exchange(9091, path, {}, body)
        connection.assert_not_called()

    @patch.object(t, "exchange")
    def test_custom_ports_and_paths(self, send):
        send.return_value = (200, None, reply(STATS))
        client = t.Transmission(b"fixture", port=19191, rpc_path="/alt/rpc")
        client.stats()
        self.assertEqual(send.call_args.args[:2], (19191, "/alt/rpc"))
        send.return_value = (200, None, {"MediaContainer": {"size": 0}})
        t.plex(b"fixture", port=17890)
        self.assertEqual(send.call_args.args[:2], (17890, "/status/sessions"))


if __name__ == "__main__":
    unittest.main()
