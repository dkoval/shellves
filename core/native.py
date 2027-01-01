"""Install on the current Linux host only. No SSH, shell expansion or remote resources."""

import contextlib
import fcntl
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import shutil
import stat
import subprocess
import tempfile
import time

from . import host
from .config import ConfigError, ROOT, require
from .render import render, site_config

SYSTEMCTL = "/usr/bin/systemctl"
NGINX = "/usr/sbin/nginx"
UNIT = "shellves.service"
PROGRAM = ("__init__.py", "config.py", "host.py", "adapters.py", "collector.py", "daemon.py")


class Layout:
    """Root override is for the offline installer tests only."""

    def __init__(self, root=Path("/")):
        self.base = root / "opt/shellves"
        self.releases = self.base / "releases"
        self.current = self.base / "current"
        self.previous = self.base / "previous"
        self.site = root / "etc/nginx/conf.d/shellves.conf"
        self.unit = root / "etc/systemd/system" / UNIT
        self.secrets = root / "etc/shellves/credentials"
        self.snapshot = root / "run/shellves/snapshot.json"

    def selection(self, link):
        if not os.path.lexists(link):
            return None
        require(link.is_symlink(), "Refusing to overwrite an unmanaged installation")
        target = link.readlink()
        require(
            target.parent == self.releases
            and re.fullmatch("[0-9]{14}-[a-f0-9]{8}", target.name)
            and not target.is_symlink()
            and (target / "site.conf").is_file(),
            "Invalid release link. Repair it before continuing.",
        )
        return target

    def active(self):
        current = self.selection(self.current)
        for link, name in ((self.site, "site.conf"), (self.unit, UNIT)):
            expected = current / name if current and (current / name).is_file() else None
            if expected or os.path.lexists(link):
                require(
                    link.is_symlink() and link.readlink() == expected,
                    f"Refusing to change an unmanaged or modified {link.name}",
                )
        return current


def command(*args, timeout=30):
    """Diagnostics avoid printing unrelated effective config or process environments."""
    try:
        p = subprocess.run(
            args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=False
        )
    except (OSError, subprocess.TimeoutExpired):
        raise ConfigError(
            f"{Path(args[0]).name} could not run. Check host prerequisites."
        ) from None
    require(
        p.returncode == 0, f"{Path(args[0]).name} {args[1]} failed. Check service status locally."
    )
    return p.stdout.decode(errors="replace")


def check_nginx(cfg, layout):
    text = command(NGINX, "-T")
    includes = re.search(r"^\s*include\s+/etc/nginx/conf\.d/\*\.conf\s*;", text, re.M)
    require(includes, "nginx must include /etc/nginx/conf.d/*.conf in its http block.")
    wildcard_listeners = {"ipv4": [], "ipv6": []}
    for section in re.split(r"^# configuration file ", text, flags=re.M):
        if section.startswith(str(layout.site) + ":"):
            continue
        section = re.sub(r"#.*", "", section)
        for address, flags in re.findall(r"\blisten\s+([^;\s]+)([^;]*);", section):
            if address in ("80", "0.0.0.0:80", "*:80"):
                wildcard_listeners["ipv4"].append(flags.split())
            elif address == "[::]:80":
                wildcard_listeners["ipv6"].append(flags.split())
        for names in re.findall(r"\bserver_name\s+([^;]+);", section):
            require(
                cfg["host"] not in names.lower().replace('"', "").replace("'", "").split(),
                "That hostname is already in nginx. Choose a separate server.host.",
            )

    for listeners in wildcard_listeners.values():
        require(
            not listeners
            or any("default_server" in flags or "default" in flags for flags in listeners),
            "Existing port 80 listener uses an implicit default. Make its default_server explicit before installing.",
        )


def preflight(cfg, layout):
    layout.active()
    require(
        layout.site.parent.is_dir() and layout.unit.parent.is_dir(),
        "Missing nginx/systemd directories",
    )
    require(Path("/run/systemd/system").is_dir(), "systemd must be the service manager")
    command(SYSTEMCTL, "is-active", "--quiet", "nginx")
    check_nginx(cfg, layout)
    site_config(cfg, "/srv/site")
    if cfg["enabled"]:
        require(
            os.uname().machine in ("x86_64", "aarch64"), "Use static mode on this CPU architecture."
        )
        check = command(
            "/usr/bin/python3", "-I", "-B", "-c", "import sys; print(sys.version_info >= (3, 11))"
        )
        require(check.strip() == "True", "/usr/bin/python3 must be Python 3.11 or newer.")
        host.settings(cfg)
        command("/usr/bin/systemd-analyze", "verify", str(ROOT / "deploy" / UNIT))
        if not layout.unit.is_symlink():
            require(
                not command(SYSTEMCTL, "show", "--property=FragmentPath", "--value", UNIT).strip(),
                "A different shellves.service already exists",
            )
            try:
                pwd.getpwnam("shellves-sampler")
            except KeyError:
                pass
            else:
                raise ConfigError("shellves-sampler is already a system user")
        command(
            "/usr/bin/setpriv",
            "--no-new-privs",
            "/usr/bin/python3",
            "-I",
            "-B",
            "-c",
            "import sys;sys.path.insert(0,sys.argv[1]);from core.collector import isolate;isolate()",
            str(ROOT),
        )


def doctor(cfg):
    site_config(cfg, "/srv/site")
    if cfg["enabled"]:
        host.settings(cfg)
    if os.geteuid() == 0:
        preflight(cfg, Layout())
        print("Native checks passed including systemd and effective nginx configuration.")
    else:
        require(
            Path(NGINX).is_file() and Path("/run/systemd/system").is_dir(),
            "nginx and systemd required",
        )
        print(
            "Basic checks passed. sudo ./shellves doctor also checks effective nginx and service isolation."
        )


def swap(link, target):
    if target is None:
        link.unlink(missing_ok=True)
        return
    tmp = link.with_name("." + link.name + "-" + secrets.token_hex(5))
    tmp.symlink_to(target)
    try:
        os.replace(tmp, link)
    finally:
        tmp.unlink(missing_ok=True)


def safe_dir(path, mode=0o755):
    require(not path.is_symlink(), f"Unexpected symlink at {path.name}")
    path.mkdir(mode=mode, exist_ok=True)
    s = path.stat()
    require(
        s.st_uid == os.geteuid() and stat.S_ISDIR(s.st_mode) and not s.st_mode & 0o022,
        f"Unsafe permissions on {path.name}",
    )


@contextlib.contextmanager
def locked(layout):
    safe_dir(layout.base)
    safe_dir(layout.releases)
    fd = os.open(layout.base, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    except BlockingIOError:
        raise ConfigError("Another Shellves installation is in progress") from None
    finally:
        os.close(fd)


def prepare(cfg, release):
    release.mkdir()
    folder = release / "www"
    render(cfg, folder, live=cfg["enabled"], native=True)
    (release / "site.conf").write_text(site_config(cfg, folder))
    if cfg["enabled"]:
        settings = host.settings(cfg)
        (release / "settings.json").write_text(json.dumps(settings))
        (release / "core").mkdir()
        for f in PROGRAM:
            shutil.copyfile(ROOT / "core" / f, release / "core" / f)
        shutil.copyfile(ROOT / "deploy" / UNIT, release / UNIT)
    # Ensure readability for nginx and the dynamic service user even under umask 077.
    for p in [release, *release.rglob("*")]:
        p.chmod(0o755 if p.is_dir() else 0o644)


def wait_snapshot(layout, target):
    keys = set(json.loads((target / "settings.json").read_bytes())["keys"])
    for _ in range(60):
        if layout.snapshot.is_file():
            data = json.loads(layout.snapshot.read_bytes())
            if set(data["sources"]) == keys and abs(data["generated"] - time.time()) < 10:
                command(SYSTEMCTL, "is-active", "--quiet", UNIT)
                return
        time.sleep(0.2)
    raise ConfigError("Missing fresh telemetry. Review systemd status and the host prerequisites.")


def verify_effective(layout, target):
    command(NGINX, "-t")
    text = command(NGINX, "-T")
    if target:
        require(
            (target / "site.conf").read_text().strip() in text, "nginx did not include this site"
        )
    else:
        require(str(layout.releases) not in text, "nginx still references an old release")


def apply(layout, target):
    has_service = target and (target / UNIT).is_file()
    had_service = layout.unit.is_symlink()
    if had_service and not has_service:
        command(SYSTEMCTL, "disable", "--now", UNIT)
    swap(layout.current, target)
    swap(layout.site, target / "site.conf" if target else None)
    if has_service or had_service:
        swap(layout.unit, target / UNIT if has_service else None)
        command(SYSTEMCTL, "daemon-reload")
    verify_effective(layout, target)
    if has_service:
        command(SYSTEMCTL, "enable", UNIT)
        command(SYSTEMCTL, "restart", UNIT)
        wait_snapshot(layout, target)
    command(SYSTEMCTL, "reload", "nginx")


def activate(layout, old, target):
    try:
        apply(layout, target)
        swap(layout.previous, old)
    except BaseException:
        try:
            apply(layout, old)
        except Exception as recovery:
            raise ConfigError(
                "Recovery incomplete. Inspect nginx -t and systemctl status shellves locally."
            ) from recovery
        raise


def install(cfg, layout=None):
    layout = layout or Layout()
    with locked(layout):
        old = layout.active()
        layout.selection(layout.previous)
        preflight(cfg, layout)
        if cfg["enabled"]:
            safe_dir(layout.secrets.parent)
            safe_dir(layout.secrets, 0o700)
            layout.secrets.chmod(0o700)
        release = layout.releases / (
            time.strftime("%Y%m%d%H%M%S", time.gmtime()) + "-" + secrets.token_hex(4)
        )
        prepare(cfg, release)
        activate(layout, old, release)
        print(f"Installed {release.name}. Open http://{cfg['host']}/ from an allowed device.")


def rollback(layout=None):
    layout = layout or Layout()
    with locked(layout):
        old = layout.active()
        previous = layout.selection(layout.previous)
        require(
            old and previous, "No previous release to restore. For a first install use uninstall."
        )
        activate(layout, old, previous)
        print("Restored", previous.name)


def uninstall(layout=None):
    layout = layout or Layout()
    require(layout.base.exists(), "No managed installation found")
    with locked(layout):
        old = layout.active()
        require(old, "No managed installation found")
        layout.selection(layout.previous)
        activate(layout, old, None)
        print("Removed the managed site and service. Releases and local credentials were retained.")


def credentials(app, remove=False):
    import getpass
    import resource
    import sys
    import termios
    import warnings
    from .adapters import plex, Transmission

    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    layout = Layout()
    with locked(layout):
        active = layout.active()
        require(active and layout.unit.is_symlink(), "Install telemetry first")
        settings = json.loads((active / "settings.json").read_bytes())
        dest = layout.secrets / app
        if remove:
            dest.unlink(missing_ok=True)
        else:
            require(
                app in settings["apis"], "Enable that integration and install the new config first"
            )
            require(sys.stdin.isatty(), "Credentials require an interactive terminal")
            termios.tcgetattr(sys.stdin)
            warnings.simplefilter("error", getpass.GetPassWarning)
            api = settings["apis"][app]
            try:
                if app == "plex":
                    value = getpass.getpass("Plex token (hidden): ").strip().encode("ascii")
                    if not value or len(value) > 2048:
                        raise ValueError()
                    plex(value, **api)
                else:
                    name = getpass.getpass("Transmission username (hidden): ")
                    secret = getpass.getpass("Transmission password (hidden): ")
                    if not name or ":" in name or not secret:
                        raise ValueError()
                    value = (name + ":" + secret).encode()
                    Transmission(value, **api).stats()
            except Exception:
                raise ConfigError(
                    "Credential could not be verified. No changes were made."
                ) from None
            with tempfile.NamedTemporaryFile(dir=layout.secrets, delete=False) as f:
                try:
                    # Never forward an existing login after a port/path change.
                    f.write(json.dumps(api, sort_keys=True).encode() + b"\n" + value)
                    f.flush()
                    os.replace(f.name, dest)
                finally:
                    Path(f.name).unlink(missing_ok=True)
        command(SYSTEMCTL, "restart", UNIT)
        wait_snapshot(layout, active)
        print(app, "removed" if remove else "verified")
