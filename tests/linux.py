"""Non-root native rehearsal. Only disposable loopback listeners and test state."""

import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from core import native  # noqa: E402
from core.config import load, ConfigError  # noqa: E402


def run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=18)
    if p.returncode:
        # Never log host configuration, environment or raw payloads.
        raise RuntimeError(f"{Path(cmd[0]).name} exited with {p.returncode}")
    return p.stdout


def probe(port, path, host="localhost", method="GET"):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        c.request(method, path, headers={"Host": host})
        r = c.getresponse()
        return r.status, dict(r.getheaders()), r.read()
    finally:
        c.close()


def unit_check(tmp):
    # Exercise unit linking in an isolated offline systemd root.
    unit = tmp / "opt/shellves/releases/test/shellves.service"
    unit.parent.mkdir(parents=True)
    unit.write_bytes((ROOT / "deploy/shellves.service").read_bytes())
    folder = tmp / "etc/systemd/system"
    folder.mkdir(parents=True)
    link = folder / "shellves.service"
    link.symlink_to("/opt/shellves/releases/test/shellves.service")
    run(["systemctl", "--root", str(tmp), "enable", "shellves.service"])
    assert (folder / "multi-user.target.wants/shellves.service").is_symlink()
    # Repeat the same operation as a versioned update.
    replacement = unit.parent.parent / "replacement" / unit.name
    replacement.parent.mkdir()
    replacement.write_bytes(unit.read_bytes())
    native.swap(link, Path("/opt/shellves/releases/replacement/shellves.service"))
    run(["systemctl", "--root", str(tmp), "enable", "shellves.service"])
    wanted = folder / "multi-user.target.wants/shellves.service"
    assert "test/" not in str(wanted.readlink()), "startup link still selects a previous release"
    run(["systemctl", "--root", str(tmp), "disable", "shellves.service"])
    assert not (folder / "multi-user.target.wants/shellves.service").is_symlink()
    run(["systemd-analyze", "verify", str(ROOT / "deploy/shellves.service")])
    print("PASS: offline unit verification and enable/disable in temporary root")


def smoke(tmp):
    tmp = tmp.resolve()
    layout = native.Layout(tmp)
    layout.site.parent.mkdir(parents=True)
    layout.unit.parent.mkdir(parents=True)
    layout.base.parent.mkdir()
    layout.snapshot.parent.mkdir(parents=True)
    with socket.socket() as test:
        test.bind(("127.0.0.1", 0))
        port = test.getsockname()[1]
    # nginx uses only the generated site in a temporary config.
    conf = tmp / "test.conf"
    isolated = tmp / "isolated.conf"
    conf.write_text(f"""pid {tmp}/nginx.pid;
error_log {tmp}/error.log notice;
worker_processes 1;
events {{worker_connections 64;}}
http {{
 include /etc/nginx/mime.types;
 access_log off;
 client_body_temp_path {tmp}/body;
 proxy_temp_path {tmp}/proxy;
 fastcgi_temp_path {tmp}/fastcgi;
 uwsgi_temp_path {tmp}/uwsgi;
 scgi_temp_path {tmp}/scgi;
 server {{listen 127.0.0.1:{port} default_server; server_name _; return 410;}}
 include {isolated};
}}
""")
    cli = ["/usr/sbin/nginx", "-p", str(tmp) + "/", "-e", "stderr", "-c", str(conf)]
    child = None

    def stop():
        nonlocal child
        if child is not None:
            child.terminate()
            child.wait(timeout=6)
            child = None
        layout.snapshot.unlink(missing_ok=True)

    def verify(env, target):
        text = env.site.read_text() if target else ""
        text = text.replace("listen 80;", f"listen 127.0.0.1:{port};").replace(
            "listen [::]:80;", ""
        )
        text = text.replace("/run/shellves/snapshot.json", str(layout.snapshot))
        assert "listen 80;" not in text and "listen [::]" not in text
        isolated.write_text(text)
        run(cli + ["-t"])
        assert text.strip() in run(cli + ["-T"])

    def ctl(cmd, action, *args, **kw):
        nonlocal child
        assert cmd == native.SYSTEMCTL
        if action == "reload":
            assert args == ("nginx",)
            pid = (tmp / "nginx.pid").read_text().strip()
            children = Path("/proc") / pid / "task" / pid / "children"
            previous = set(children.read_text().split())
            run(cli + ["-s", "reload"])
            for _ in range(120):
                running = set(children.read_text().split())
                if running and not previous.intersection(running):
                    return
                time.sleep(0.04)
            raise RuntimeError("Test master did not retire previous workers")
        if action == "disable":
            stop()
        elif action == "restart":
            stop()
            # No real credentials and no native app requests.
            child = subprocess.Popen(
                [
                    "setpriv",
                    "--no-new-privs",
                    sys.executable,
                    "-I",
                    "-B",
                    "-c",
                    """import sys,json
from pathlib import Path
base=Path(sys.argv[1])
sys.path.insert(0,str(base))
from core.collector import run  # noqa: E402
run(json.loads((base/'settings.json').read_bytes()),base/'nonexistent',Path(sys.argv[2]))""",
                    str(layout.current),
                    str(layout.snapshot.parent),
                ],
                stderr=subprocess.DEVNULL,
            )
        elif action == "is-active":
            assert child and child.poll() is None
        else:
            assert action in ("daemon-reload", "enable")

    def wait(title, status=200):
        for _ in range(100):
            code, _, body = probe(port, "/")
            if code == status and title.encode() in body:
                return
            time.sleep(0.04)
        raise RuntimeError("site did not reach expected state")

    cfg = load(ROOT / "examples/server.toml")
    cfg["host_seconds"] = 1
    # Some CI machines have a container root with no real device identity.
    if not any(m["mount"] == "/" for m in native.host.mounts()):
        cfg["widgets"]["storage"] = False
    isolated.write_text("")
    run(cli)
    try:
        with (
            patch.object(native, "command", ctl),
            patch.object(native, "preflight"),
            patch.object(native, "verify_effective", verify),
        ):
            native.install(cfg, layout)
            wait("<title>Home</title>")
            time.sleep(2.4)
            assert probe(port, "/plex")[1]["Location"] == "http://localhost:32400/web/"
            assert probe(port, "/transmission/")[0] == 302
            assert probe(port, "/LICENSE.txt")[2] == (ROOT / "LICENSE").read_bytes()
            assert probe(port, "/Geist-OFL.txt")[2] == (ROOT / "licenses/Geist-OFL.txt").read_bytes()
            assert probe(port, "/api/telemetry", method="POST")[0] == 405
            assert probe(port, "/", host="other.invalid")[0] == 410
            for forbidden in (
                "/shellves.toml",
                "/LICENSE",
                "/other.txt",
                "/settings.json",
                "/core/daemon.py",
                "/snapshot.json",
                "/api/telemetry/",
            ):
                assert probe(port, forbidden)[0] == 404
            code, h, body = probe(port, "/api/telemetry")
            assert (
                code == 200
                and h["Cache-Control"] == "no-store"
                and h["Content-Type"] == "application/json"
            )
            s = json.loads(body)["sources"]
            assert s["plex"]["status"] == s["transmission"]["status"] == "unconfigured"
            assert len(s["memory"]["value"]["samples"]) >= 2 and s["cpu"]["status"] == "ok"
            if cfg["widgets"]["storage"]:
                assert s["vol1"]["status"] == "ok"
            print(
                "PASS: real Linux counters, Landlock, local nginx routes, headers, host and method guards"
            )
            second = load(ROOT / "examples/links.toml")
            native.install(second, layout)
            wait("<title>Harbor</title>")
            assert probe(port, "/api/telemetry")[0] == 404
            native.rollback(layout)
            wait("<title>Home</title>")
            assert probe(port, "/api/telemetry")[0] == 200
            broken = dict(second, title="Rejected")

            def fail(env, target):
                if (
                    target
                    and (target / "www/index.html").read_text().find("<title>Rejected</title>") >= 0
                ):
                    raise ConfigError("simulated invalid switch")
                verify(env, target)

            with patch.object(native, "verify_effective", fail):
                try:
                    native.install(broken, layout)
                except ConfigError:
                    pass
                else:
                    raise AssertionError("failed switch was not rejected")
            wait("<title>Home</title>")
            assert probe(port, "/api/telemetry")[0] == 200
            denied = dict(second, allow=["::1/128"])
            native.install(denied, layout)
            wait("", 403)
            assert probe(port, "/books")[0] == 403
            native.uninstall(layout)
            wait("", 410)
            assert not layout.site.exists() and child is None
            print(
                "PASS: reversible upgrade, rollback, forced failure, restricted routes and removal"
            )
    finally:
        stop()
        run(cli + ["-s", "quit"])
        for _ in range(80):
            if not (tmp / "nginx.pid").exists():
                break
            time.sleep(0.05)


if __name__ == "__main__":
    if sys.platform != "linux" or os.getuid() == 0:
        raise SystemExit("Run as an ordinary Linux user, with nginx and systemd tools available")
    with tempfile.TemporaryDirectory() as d:
        unit_check(Path(d) / "units")
        smoke(Path(d) / "root")
