"""Unprivileged service. Publishes only explicitly enabled aggregate measurements."""

import collections
import json
import math
import os
from pathlib import Path
import threading
import time
from .adapters import AuthError, Transmission, plex
from .host import (
    busy,
    check,
    cpu_row,
    interfaces,
    memory,
    pressure,
    rates,
    swap,
    temperature,
    volume,
)

RUNTIME = Path("/run/shellves")


class Source:
    def __init__(self, interval, read):
        self.interval, self.read = interval, read
        self.status = "loading" if read else "unconfigured"
        self.value = self.last = self.worker = None
        self.next = self.failures = 0

    def complete(self, stamp, value):
        self.status = "ok" if value is not None else "loading"
        self.last = stamp if value is not None else self.last
        self.value = value
        self.failures = 0

    def fail(self, stamp, auth):
        self.value = None
        self.status = "stale" if self.last else "unavailable"
        self.failures = min(self.failures + 1, 6)
        self.next = (
            math.inf if auth else time.monotonic() + min(600, self.interval * 2**self.failures)
        )

    def public(self):
        return dict(status=self.status, last=self.last, value=self.value)

    def run(self):
        try:
            self.outcome = ("ok", self.read())
        except AuthError:
            self.outcome = ("auth", None)
        except Exception:
            self.outcome = ("error", None)

    def poll(self, now, stamp):
        if not self.read:
            return
        if self.worker:
            if self.worker.is_alive():
                if now - self.start > 4 and not self.expired:
                    self.fail(stamp, False)
                    self.expired = True
                return
            self.worker = None
            kind, data = self.outcome
            if kind == "auth" or (not self.expired and kind != "ok"):
                self.fail(stamp, kind == "auth")
            elif not self.expired:
                self.complete(stamp, data)
        if now >= self.next:
            self.start = now
            self.next = now + self.interval
            self.expired = False
            self.worker = threading.Thread(target=self.run, daemon=True)
            self.worker.start()


def credential(folder, name, endpoint):
    try:
        header, separator, value = (folder / ("app_" + name)).read_bytes().partition(b"\n")
        if separator and json.loads(header) == endpoint and value:
            return value
    except (ValueError, OSError):
        return None


class Collector:
    def __init__(self, cfg, creds):
        self.cfg = cfg
        self.previous = {}
        size = max(2, math.ceil(180 / cfg["host_seconds"]))
        self.history = collections.deque(maxlen=size)
        self.ram_history = collections.deque(maxlen=size)
        self.trends = {k: collections.deque(maxlen=size) for k in ("network", "temperature")}
        self.ram_total = None
        self.devices = []
        self.hosts = {
            k: fn
            for k, fn in {
                "cpu": self.cpu,
                "network": self.network,
                "memory": self.ram,
                "temperature": temperature,
                "swap": lambda: swap(Path("/proc/meminfo").read_text()),
                "pressure": pressure,
                "uptime": lambda: int(float(Path("/proc/uptime").read_text().split()[0])),
            }.items()
            if k in cfg["keys"]
        }
        self.sources = {k: Source(cfg["host_seconds"], True) for k in self.hosts}
        self.work = {}
        for key, entry in cfg["volumes"].items():

            def disk(m=entry):
                return volume(m, m["low_percent"], m["low_gib"])

            self.work[key] = Source(cfg["storage_seconds"], disk)
        for key, api in cfg["apis"].items():
            auth = credential(creds, key, api)
            if key == "plex":

                def sessions(token=auth, port=api["port"]):
                    return plex(token, port)

                self.work[key] = Source(cfg["app_seconds"], sessions if auth else None)
            if key == "transmission":
                rpc = Transmission(auth, **api) if auth else None
                self.work[key] = Source(cfg["app_seconds"], rpc.stats if rpc else None)
                self.work["torrents"] = Source(cfg["storage_seconds"], rpc.counts if rpc else None)
        self.sources.update(self.work)
        check(set(cfg["keys"]) == set(self.sources))

    def difference(self, key, current, fn):
        now = time.monotonic()
        old, start = self.previous.get(key, (None, now))
        self.previous[key] = (current, now)
        return fn(old, current, now - start)

    def cpu(self):
        with open("/proc/stat") as f:
            value = self.difference("cpu", cpu_row(f.readline()), busy)
        if value is None:
            self.history.clear()
            return None
        self.history.append(value)
        return dict(busy=value, samples=list(self.history))

    def ram(self):
        reading = memory(Path("/proc/meminfo").read_text())
        if self.ram_total != reading["total"]:
            self.ram_history.clear()
            self.ram_total = reading["total"]
        self.ram_history.append(reading["used"])
        return dict(reading, samples=list(self.ram_history))

    def network(self):
        names = self.cfg["interfaces"]
        if names == "auto":
            names = interfaces()
        if names != self.devices:
            self.previous.pop("network", None)
            self.devices = names
        counters = []
        for device in names:
            root = Path("/sys/class/net") / device
            counters.extend(
                int((root / "statistics" / s).read_text()) for s in ("rx_bytes", "tx_bytes")
            )
        check(counters)
        return self.difference("network", counters, rates)

    def sample(self):
        for key, fn in self.hosts.items():
            source = self.sources[key]
            try:
                value = fn()
                if key in self.trends:
                    history = self.trends[key]
                    if value is None:
                        history.clear()
                    else:
                        if key == "temperature":
                            history.append(value)
                            value = dict(celsius=value)
                        else:
                            history.append([value["rx"], value["tx"]])
                        value["samples"] = list(history)
                source.complete(int(time.time()), value)
            except Exception:
                self.previous.pop(key, None)
                if key in self.trends:
                    self.trends[key].clear()
                if key == "memory":
                    self.ram_history.clear()
                source.fail(int(time.time()), False)

    def snapshot(self):
        return dict(
            version=1,
            generated=int(time.time()),
            sources={k: v.public() for k, v in self.sources.items()},
        )


def publish(folder, data):
    name = folder / (".pending-" + os.urandom(12).hex())
    fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(json.dumps(data, separators=(",", ":"), allow_nan=False).encode())
            f.flush()
            os.fchmod(f.fileno(), 0o644)
        os.replace(name, folder / "snapshot.json")
    finally:
        name.unlink(missing_ok=True)


def run(cfg, creds, folder=RUNTIME, once=False):
    service = Collector(cfg, creds)
    isolate()
    due = 0
    while True:
        now = time.monotonic()
        if now >= due:
            due = now + cfg["host_seconds"]
            service.sample()
        for source in service.work.values():
            source.poll(now, int(time.time()))
        publish(folder, service.snapshot())
        if once:
            return
        next_event = min([due] + [s.next for s in service.work.values() if s.read and not s.worker])
        if any(s.worker and not s.expired for s in service.work.values()):
            next_event = min(next_event, now + 0.20)
        time.sleep(max(0.01, next_event - time.monotonic()))


def isolate():
    """Linux x86-64 and AArch64 Landlock. Allow file reads only where runtime counters and stdlib live."""
    import ctypes as c
    import encodings.idna  # noqa: F401 - load the socket codec before filesystem restrictions
    import struct

    check(os.uname().machine in ("x86_64", "aarch64"))
    libc = c.CDLL(None, use_errno=True)

    def call(n, *args):
        r = libc.syscall(n, *args)
        if r < 0:
            raise OSError(c.get_errno(), "Landlock")
        return r

    rights = (1 << 2) | (1 << 3)  # READ_FILE, READ_DIR
    rules = call(444, struct.pack("Q", rights), 8, 0)
    try:
        for folder in ["/proc", "/sys", "/run/udev/data", "/usr/lib"]:
            if not Path(folder).exists():
                continue
            fd = os.open(folder, os.O_PATH | os.O_DIRECTORY)
            try:
                call(445, rules, 1, struct.pack("Qi", rights, fd), 0)
            finally:
                os.close(fd)
        # systemd sets NoNewPrivileges before exec. Children inherit these rules.
        call(446, rules, 0)
    finally:
        os.close(rules)
