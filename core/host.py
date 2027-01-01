"""Linux accounting and explicit, pinned volume discovery."""

import json
import os
import re
from pathlib import Path
from .config import require, sources


def check(condition):
    if not condition:
        raise ValueError("invalid measurement")


def cpu_row(line):
    fields = line.split()
    check(fields[0] == "cpu" and len(fields) >= 9)
    # user/nice already include guest/guest_nice.
    return list(map(int, fields[1:9]))


def delta(before, now, dt):
    if not before or len(before) != len(now) or dt <= 0:
        return None
    d = [v - u for u, v in zip(before, now)]
    return None if min(d) < 0 else d


def busy(before, now, dt):
    d = delta(before, now, dt)
    if not d or not sum(d):
        return None
    return round(100 * (sum(d) - d[3] - d[4]) / sum(d), 2)


def rates(before, now, dt):
    d = delta(before, now, dt)
    if not d:
        return None
    rx, tx = [sum(d[i::2]) for i in [0, 1]]
    return dict(rx=round(rx * 8 / dt), tx=round(tx * 8 / dt))


def memory(text):
    values = {
        k: int(v) * 1024 for k, v in re.findall(r"^(MemTotal|MemAvailable):\s+(\d+) kB", text, re.M)
    }
    total, available = values["MemTotal"], values["MemAvailable"]
    check(total > 0 and 0 <= available <= total)
    return dict(total=total, used=total - available)


def swap(text):
    fields = {
        k: int(v) * 1024 for k, v in re.findall(r"^(SwapTotal|SwapFree):\s+(\d+) kB", text, re.M)
    }
    total, free = fields["SwapTotal"], fields["SwapFree"]
    check(free <= total)
    return dict(total=total, used=total - free)


def pressure(root=Path("/proc/pressure")):
    """Share of time when at least one task was waiting, Linux PSI avg10."""
    readings = {}
    for key in ("cpu", "memory", "io"):
        match = re.search(r"^some avg10=(\d+\.\d+)(?:\s|$)", (root / key).read_text(), re.M)
        check(match and 0 <= float(match[1]) <= 100)
        readings[key] = float(match[1])
    return readings


def temperature(root=Path("/sys/class/hwmon")):
    """Hottest identified CPU package/die. Never read disk or generic zone temperatures."""
    found = []
    for device in root.glob("hwmon*"):
        try:
            driver = (device / "name").read_text().strip()
        except OSError:
            continue
        if driver not in ("coretemp", "k10temp"):
            continue
        for label in device.glob("temp*_label"):
            try:
                name = label.read_text().strip()
                if driver == "coretemp" and not re.fullmatch(r"Package id \d+", name):
                    continue
                if driver == "k10temp" and name != "Tdie":
                    continue
                sensor = label.name.removesuffix("_label")
                value = int(label.with_name(sensor + "_input").read_text())
                if 0 <= value <= 150000:
                    found.append(value)
            except (OSError, ValueError):
                continue
    check(found)
    return round(max(found) / 1000, 1)


def space(f, pct, gib):
    check(f.f_frsize > 0 and f.f_blocks > 0 and 0 <= f.f_bavail <= f.f_bfree <= f.f_blocks)
    total, used, avail = (n * f.f_frsize for n in (f.f_blocks, f.f_blocks - f.f_bfree, f.f_bavail))
    return dict(
        total=total, used=used, available=avail, low=avail <= max(total * pct / 100, gib * 2**30)
    )


def mounts():
    # Kernel and udev metadata only. Never enumerate a mounted filesystem.
    result = []
    for line in Path("/proc/self/mountinfo").read_text().splitlines():
        p = line.split()
        fs = p[p.index("-") + 1]
        if fs not in ("exfat", "ext4", "xfs", "btrfs", "ntfs3", "vfat"):
            continue
        mount = re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), p[4])
        try:
            udev = Path("/run/udev/data/b" + p[2]).read_text()
        except OSError:
            udev = ""
        identity = re.search(r"^E:ID_FS_UUID=(.+)$", udev, re.M)
        if identity or mount == "/":
            result.append(
                dict(uuid=identity[1] if identity else "root", mount=mount, type=fs, device=p[2])
            )
    return result


def unique(entries):
    group = {}
    for entry in sorted(entries, key=lambda m: len(m["mount"])):
        group.setdefault(entry["uuid"], entry)
    return list(group.values())


def volume(expected, pct, gib):
    def lookup():
        for actual in mounts():
            if all(actual[k] == expected[k] for k in ("uuid", "mount", "type")):
                return actual["device"]
        raise OSError("mount missing")

    dev = lookup()
    power = Path("/sys/dev/block", dev).resolve().parent / "device/power/runtime_status"
    if power.exists() and power.read_text().strip() in ("suspended", "suspending"):
        raise OSError("sleeping")
    fd = os.open(expected["mount"], os.O_PATH | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        device = os.fstat(fd).st_dev
        if f"{os.major(device)}:{os.minor(device)}" != dev:
            raise OSError("mount changed")
        result = space(os.statvfs(fd), pct, gib)
        if lookup() != dev:
            raise OSError("mount replaced")
        return result
    finally:
        os.close(fd)


def interfaces():
    """Only physical interfaces by default. Allow an explicit VM interface instead."""
    return sorted(
        p.name
        for p in Path("/sys/class/net").iterdir()
        if (p / "device").exists() and p.name != "lo"
    )


def discover():
    print("# Physical interfaces (or configure one explicitly for a VM)")
    print("interfaces = " + json.dumps(interfaces()))
    print("\n# Candidate mount points. Keep only the ones you want to monitor.")
    for i, entry in enumerate(unique(mounts()), 1):
        name = "System" if entry["mount"] == "/" else f"Volume {i}"
        print(f'\n[[volumes]]\nname = "{name}"\nmount = ' + json.dumps(entry["mount"]))


def settings(cfg):
    """Build the private collector input. Drop all display text and launcher URLs."""
    keys = list(sources(cfg))
    require(keys, "Enable a widget or an integration before installing the collector")
    entries, identities = {}, set()
    if cfg["widgets"]["storage"] and cfg["volumes"]:
        available = mounts()
        for requested in cfg["volumes"]:
            matches = [m for m in available if m["mount"] == requested["mount"]]
            require(
                len(matches) == 1,
                requested["id"] + ": unavailable or unsupported mount. Check ./shellves discover.",
            )
            identity = matches[0]
            require(
                identity["uuid"] not in identities,
                "Two volumes refer to the same filesystem. Keep just one.",
            )
            identities.add(identity["uuid"])
            entries[requested["id"]] = {
                **{k: identity[k] for k in ("uuid", "mount", "type")},
                **{k: requested[k] for k in ("low_percent", "low_gib")},
            }
    apis = {
        app["integration"]: {k: app[k] for k in ("port", "rpc_path") if k in app}
        for app in cfg["apps"]
        if app["integration"] in keys
    }
    return dict(
        keys=keys,
        volumes=entries,
        apis=apis,
        interfaces=cfg["interfaces"],
        host_seconds=cfg["host_seconds"],
        app_seconds=cfg["app_seconds"],
        storage_seconds=cfg["storage_seconds"],
    )
