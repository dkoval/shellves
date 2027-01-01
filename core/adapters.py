"""Bounded read-only app endpoints. No redirection, proxy use or raw data persistence."""

import base64
import http.client
import json
import math
import re
import threading
from .host import check

MAX_BODY = 1024 * 1024


def number(v):
    check(type(v) in (float, int) and math.isfinite(v) and 0 <= v < 2**53)
    return v


class AuthError(Exception):
    pass


def exchange(port, path, headers, payload=None):
    check(type(port) is int and 0 < port < 65536)
    if payload is None:
        check(path == "/status/sessions")
    else:
        check(re.fullmatch(r"/(?:[A-Za-z0-9_-]+/)*rpc", path))
        check(
            (payload.get("method"), payload.get("params"))
            in [("session_stats", {}), ("torrent_get", {"fields": ["status"]})]
        )
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        body = None if payload is None else json.dumps(payload).encode()
        c.request(
            "GET" if body is None else "POST",
            path,
            body,
            {"Accept": "application/json", "Connection": "close", **headers},
        )
        r = c.getresponse()
        if r.status != 200:
            return r.status, r.getheader("X-Transmission-Session-Id"), None
        size = r.getheader("Content-Length")
        check(size is None or 0 <= int(size) <= MAX_BODY)
        raw = r.read(MAX_BODY + 1)
        check(len(raw) <= MAX_BODY)
        return 200, None, json.loads(raw)
    finally:
        c.close()


def decision(item):
    trans = item.get("TranscodeSession") or {}
    fields = [trans.get(k) for k in ("videoDecision", "audioDecision")]
    media = item.get("Media", [])
    active = [m for m in media if m.get("selected") in (True, 1, "1")]
    if len(media) == 1:
        active = media
    for m in active:
        for part in m.get("Part", []):
            if len(m["Part"]) == 1 or part.get("selected") in (True, 1, "1"):
                fields.append(part.get("decision"))
                fields.extend(
                    s.get("decision")
                    for s in part.get("Stream", [])
                    if s.get("streamType") in (1, 2) and s.get("selected") in (1, True, "1")
                )
    values = {v.lower() for v in fields if isinstance(v, str)}
    if "transcode" in values:
        return "transcode"
    if "copy" in values or "directstream" in values:
        return "copy"
    if "directplay" in values:
        return "direct"
    return None


def plex_data(body):
    c = body["MediaContainer"]
    items = c.get("Metadata", [])
    check(type(c.get("size")) is int and isinstance(items, list) and len(items) == c["size"])
    result = dict(playing=0, paused=0, buffering=0, other=0, transcoding=0, video=0, music=0)
    unknown = False
    for item in items:
        state = item["Player"]["state"]
        check(isinstance(state, str))
        result[state if state in ("playing", "paused", "buffering") else "other"] += 1
        if state == "playing":
            kind = item.get("type")
            result["video"] += int(kind in ("movie", "episode", "clip", "video", "live"))
            result["music"] += int(kind == "track")
            mode = decision(item)
            result["transcoding"] += int(mode == "transcode")
            unknown |= mode is None
    if unknown:
        result["transcoding"] = None
    return result


def plex(token, port=32400):
    code, _, data = exchange(
        port,
        "/status/sessions",
        {
            "X-Plex-Client-Identifier": "shellves-telemetry-local-v1",
            "X-Plex-Product": "Shellves",
            "X-Plex-Version": "1",
            "X-Plex-Token": token.decode("ascii"),
        },
    )
    if code in (401, 403):
        raise AuthError()
    check(code == 200)
    return plex_data(data)


def stats(result):
    check(isinstance(result, dict) and isinstance(result.get("current_stats"), dict))
    session = result["current_stats"]
    return dict(
        down=number(result["download_speed"]),
        up=number(result["upload_speed"]),
        received=number(session["downloaded_bytes"]),
        sent=number(session["uploaded_bytes"]),
    )


def counts(result):
    rows = result["torrents"]
    check(isinstance(rows, list))
    labels = ["stopped", "queued", "checking", "queued", "downloading", "queued", "seeding"]
    out = dict.fromkeys(labels, 0)
    for row in rows:
        status = row["status"]
        check(type(status) is int and 0 <= status < len(labels))
        out[labels[status]] += 1
    return out


class Transmission:
    def __init__(self, auth, port=9091, rpc_path="/transmission/rpc"):
        self.port = port
        self.rpc_path = rpc_path
        self.headers = {
            "Content-Type": "application/json",
            "Authorization": "Basic " + base64.b64encode(auth).decode("ascii"),
        }
        self.rejected = False
        self.lock = threading.Lock()

    def call(self, method, params):
        with self.lock:
            if self.rejected:
                raise AuthError()
            request = dict(jsonrpc="2.0", method=method, params=params, id=1)
            for attempt in range(2):
                code, session, body = exchange(
                    self.port, self.rpc_path, dict(self.headers), request
                )
                if code in (401, 403):
                    self.rejected = True
                    raise AuthError()
                if code == 409 and not attempt:
                    check(isinstance(session, str) and re.fullmatch("[!-~]{1,256}", session))
                    self.headers["X-Transmission-Session-Id"] = session
                    continue
                check(
                    code == 200
                    and isinstance(body, dict)
                    and body.get("jsonrpc") == "2.0"
                    and type(body.get("id")) is int
                    and body["id"] == 1
                    and "error" not in body
                    and isinstance(body.get("result"), dict)
                )
                return body["result"]

    def stats(self):
        return stats(self.call("session_stats", {}))

    def counts(self):
        return counts(self.call("torrent_get", {"fields": ["status"]}))
