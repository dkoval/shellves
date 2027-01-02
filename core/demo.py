"""Loopback-only preview. Demo readings are synthetic and never in an install."""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import math
import mimetypes
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit

from .config import sources
from .render import render


def sample(cfg):
    stamp = int(time.time())
    step = cfg["host_seconds"]
    n = math.ceil(180 / step)
    cpu = [round(12 + 4 * math.sin(i / 2) + 17 * math.sin(i / 5) ** 12, 2) for i in range(n)]
    ram = [int((4.6 + 0.25 * math.sin(i / 4)) * 2**30) for i in range(n)]
    temperatures = [round(36 + 0.53 * v + 1.8 * math.sin(i / 4)) for i, v in enumerate(cpu)]
    traffic = [
        [
            round(
                1e6
                * (56 + 12 * math.cos(i * 0.72) + 34 * math.sin(i / 5) ** 8 + 6 * math.sin(i * 1.6))
            ),
            round(1e6 * (18 + 9 * math.sin(i * 1.1) + 14 * math.sin(i / 3) ** 6)),
        ]
        for i in range(n)
    ]
    traffic[-1] = [89300000, 23600000]
    values = {
        "cpu": dict(busy=cpu[-1], samples=cpu),
        "memory": dict(used=ram[-1], total=12 * 2**30, samples=ram),
        "temperature": dict(celsius=temperatures[-1], samples=temperatures),
        "pressure": dict(cpu=2.15, memory=0.04, io=0.86),
        "swap": dict(total=4 * 2**30, used=384 * 2**20),
        "network": dict(rx=traffic[-1][0], tx=traffic[-1][1], samples=traffic),
        "uptime": 293880,
        "plex": dict(playing=2, transcoding=1, video=2, music=0, paused=1, buffering=0, other=0),
        "transmission": dict(down=12500000, up=4800000, received=8500000000, sent=2400000000),
        "torrents": dict(stopped=1, queued=1, checking=0, downloading=2, seeding=4),
    }
    for i, v in enumerate(cfg["volumes"]):
        total, free = [(350, 211), (2048, 415), (4096, 23)][i % 3]
        values[v["id"]] = dict(
            total=total * 2**30,
            used=(total - free) * 2**30,
            available=free * 2**30,
            low=free <= max(v["low_gib"], total * v["low_percent"] / 100),
        )
    return dict(
        version=1,
        generated=stamp,
        sources={k: dict(last=stamp, status="ok", value=values[k]) for k in sources(cfg)},
    )


def handler(folder, cfg, demo):
    files = {"/" + p.name: p for p in folder.iterdir()}
    files["/"] = files["/index.html"]
    shortcuts = {"/" + a["slug"] for a in cfg["apps"]}

    class Handler(BaseHTTPRequestHandler):
        def handle(self):
            # Navigating to a shortcut can close a pending preview connection.
            try:
                super().handle()
            except (BrokenPipeError, ConnectionResetError):
                return

        def log_message(self, *args):
            pass

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            path = urlsplit(self.path).path
            if demo and path == "/api/telemetry":
                body = json.dumps(sample(cfg)).encode()
                mime = "application/json"
            elif demo and path.rstrip("/") in shortcuts:
                mime = "text/html; charset=utf-8"
                body = b'<!doctype html><title>Demo shortcut</title><h1>Demo shortcut</h1><a href="/">Back to dashboard</a>'
            elif path in files:
                mime = mimetypes.guess_type(path)[0] or "text/html"
                body = files[path].read_bytes()
            else:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header(
                "Content-Security-Policy",
                "default-src 'self'; base-uri 'none'; frame-ancestors 'none'",
            )
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

    return Handler


def preview(cfg, port, demo=False):
    with tempfile.TemporaryDirectory() as td:
        folder = Path(td) / "public"
        render(cfg, folder, live=demo, demo=demo)
        with ThreadingHTTPServer(("127.0.0.1", port), handler(folder, cfg, demo)) as http:
            label = "Synthetic demo" if demo else "Static preview"
            print(f"{label} at http://127.0.0.1:{http.server_port}/  (Ctrl-C to stop)", flush=True)
            try:
                http.serve_forever()
            except KeyboardInterrupt:
                pass
