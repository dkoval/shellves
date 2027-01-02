"""The only boundary accepting operator input. Never serialize this dict to the browser."""

import ipaddress
import re
import tomllib
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
OPTIONAL = ("temperature", "swap", "pressure")
WIDGETS = ("cpu", "memory", "network", "uptime", "storage", "apps", *OPTIONAL)
ACCENTS = ("ice", "cyan", "amber", "violet", "mint", "rose")
SYMBOLS = (
    "auto",
    "book",
    "folder",
    "photo",
    "music",
    "play",
    "server",
    "globe",
    "cloud",
    "home",
    "file",
    "shield",
    "chart",
    "branch",
    "activity",
    "lock",
)
PORTS = {"plex": 32400, "transmission": 9091}
ALLOWED = tuple(
    map(
        ipaddress.ip_network,
        (
            "127.0.0.0/8",
            "10.0.0.0/8",
            "172.16.0.0/12",
            "192.168.0.0/16",
            "169.254.0.0/16",
            "::1/128",
            "fc00::/7",
            "fe80::/10",
        ),
    )
)


class ConfigError(ValueError):
    """An actionable error without the original (potentially sensitive) value."""


def require(condition, message):
    if not condition:
        raise ConfigError(message)


def table(obj, fields, name):
    require(isinstance(obj, dict), f"{name} must be a table")
    unknown = set(obj) - set(fields.split())
    if unknown:
        field = sorted(unknown)[0]
        safe = field if re.fullmatch("[a-zA-Z_]{1,32}", field) else "(invalid name)"
        raise ConfigError(f"{name}: unknown option {safe}")


def text(value, field, limit=64):
    require(
        isinstance(value, str)
        and value.strip()
        and value.isprintable()
        and value == value.strip()
        and len(value) <= limit,
        f"{field} must have 1–{limit} printable characters without outer spaces",
    )
    return value


def choice(value, options, field):
    require(value in options, f"{field} must be one of {', '.join(options)}")
    return value


def boolean(value, field):
    require(type(value) is bool, f"{field} must be true or false")
    return value


def integer(value, field, minimum, maximum):
    require(
        type(value) is int and minimum <= value <= maximum,
        f"{field} must be an integer between {minimum} and {maximum}",
    )
    return value


def host(value):
    name = text(value, "server.host", 253).lower()
    require(
        all(
            re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", part) for part in name.split(".")
        ),
        "server.host must be one DNS name or IPv4 address, without a port",
    )
    if re.fullmatch(r"[0-9.]+", name):
        try:
            ipaddress.IPv4Address(name)
        except ValueError:
            raise ConfigError("server.host is not a valid IPv4 address") from None
    return name


def display_title(data, hostname):
    """Use only the first DNS label of the validated host unless a title was supplied."""
    if "title" in data:
        return text(data["title"], "title", 36)
    if hostname == "localhost" or re.fullmatch(r"[0-9.]+", hostname):
        return "Home"
    return hostname.partition(".")[0].capitalize()


def networks(values):
    require(
        isinstance(values, list) and 1 <= len(values) <= 32,
        "server.allow requires a list of trusted private networks",
    )
    out = []
    for value in values:
        try:
            require(type(value) is str and "%" not in value, "Expected a subnet without a scope ID")
            block = ipaddress.ip_network(value)
        except ValueError:
            raise ConfigError("server.allow contains an invalid subnet or host bits") from None
        require(
            any(b.version == block.version and block.subnet_of(b) for b in ALLOWED),
            "server.allow accepts only private, loopback and link-local subnets",
        )
        if str(block) not in out:
            out.append(str(block))
    return out


def address(value, hostname, field):
    raw = text(value, field, 1024).replace("{host}", hostname)
    # This is also interpolated as a single literal nginx return target.
    require(
        re.fullmatch(r"https?://[A-Za-z0-9.:_~+/-]+", raw),
        f"{field} needs an absolute http(s) URL with a plain path, no query, fragment or credentials",
    )
    u = urlsplit(raw)
    require(bool(u.hostname) and not u.netloc.endswith(":"), f"{field} needs a hostname")
    host(u.hostname)
    try:
        port = u.port
    except ValueError:
        raise ConfigError(f"{field} contains an invalid port") from None
    require(
        port != 0 and not set(u.path.split("/")) & {".", ".."},
        f"{field} contains an invalid port or path",
    )
    return raw


def image(base, value, field):
    if value is None:
        return None
    path = Path(text(value, field, 240))
    require(
        not path.is_absolute() and ".." not in path.parts, f"{field} must be relative to the config"
    )
    path = (base / path).resolve()
    require(
        path.is_relative_to(base) and path.is_file() and path.stat().st_size <= 4 * 1024**2,
        f"{field} must point to a local PNG, JPEG or WebP up to 4 MiB",
    )
    with path.open("rb") as f:
        start = f.read(12)
    ext = path.suffix.lower()
    require(
        (ext == ".png" and start.startswith(b"\x89PNG\r\n\x1a\n"))
        or (ext in (".jpeg", ".jpg") and start.startswith(b"\xff\xd8\xff"))
        or (ext == ".webp" and start.startswith(b"RIFF") and start[8:] == b"WEBP"),
        f"{field} is not a supported image with a matching extension",
    )
    return path


def applications(entries, base, hostname):
    require(
        isinstance(entries, list) and 1 <= len(entries) <= 64, "Define between 1 and 64 [[apps]]"
    )
    out, slugs, names, integrations = [], set(), set(), set()
    for i, app in enumerate(entries, 1):
        field = f"apps[{i}]"
        table(
            app,
            "name slug url accent integration icon symbol description group api_port rpc_path",
            field,
        )
        name = text(app.get("name"), field + ".name", 40)
        simple = re.sub("[^a-z0-9]+", "-", name.lower()).strip("-") or f"app-{i}"
        if simple[0].isdigit() or simple in ("api", "assets", "index"):
            simple = "app-" + simple
        slug = app.get("slug", simple)
        require(
            isinstance(slug, str)
            and re.fullmatch("[a-z][a-z0-9-]{0,47}", slug)
            and slug not in ("api", "assets", "index"),
            f"{field}.slug needs a unique lowercase route",
        )
        require(
            slug not in slugs and name.casefold() not in names, f"{field}: duplicate name or slug"
        )
        slugs.add(slug)
        names.add(name.casefold())
        kind = choice(app.get("integration", "link"), ("link", *PORTS), field + ".integration")
        if kind != "link":
            require(
                kind not in integrations, f"{field}: only one {kind} metrics source is supported"
            )
            integrations.add(kind)
        default = {"plex": "amber", "transmission": "cyan"}.get(kind, "ice")
        accent = choice(app.get("accent", default), ACCENTS, field + ".accent")
        symbol = choice(app.get("symbol", "auto"), SYMBOLS, field + ".symbol")
        url = address(app.get("url"), hostname, field + ".url")
        description = text(app.get("description", "Open " + name), field + ".description", 60)
        icon = image(base, app.get("icon"), field + ".icon")
        result = dict(
            name=name,
            slug=slug,
            url=url,
            integration=kind,
            accent=accent,
            symbol=symbol,
            icon=icon,
            description=description,
            group=text(app["group"], field + ".group", 24) if "group" in app else "",
        )
        require("api_port" not in app or kind != "link", f"{field}: api_port needs an integration")
        if kind != "link":
            result["port"] = integer(
                app.get("api_port", PORTS[kind]), field + ".api_port", 1, 65535
            )
        require(
            "rpc_path" not in app or kind == "transmission",
            f"{field}: rpc_path is only for Transmission",
        )
        if kind == "transmission":
            path = app.get("rpc_path", "/transmission/rpc")
            require(
                isinstance(path, str) and re.fullmatch(r"/(?:[a-zA-Z0-9_-]+/)*rpc", path),
                f"{field}.rpc_path must be a local path ending in /rpc",
            )
            result["rpc_path"] = path
        out.append(result)
    return out


def thresholds(obj, defaults):
    return {
        key: integer(obj.get(key, defaults[key]), key, 0, bound)
        for key, bound in [("low_percent", 100), ("low_gib", 1048576)]
    }


def volumes(entries, defaults):
    require(isinstance(entries, list) and len(entries) <= 24, "Use up to 24 [[volumes]] tables")
    out = []
    for i, v in enumerate(entries, 1):
        field = f"volumes[{i}]"
        table(v, "name role mount summary low_percent low_gib", field)
        name = text(v.get("name"), field + ".name", 24)
        mount = text(v.get("mount"), field + ".mount", 256)
        p = Path(mount)
        require(
            mount.startswith("/")
            and not mount.startswith("//")
            and str(p) == mount
            and ".." not in p.parts,
            f"{field}.mount needs an exact absolute Linux mount point",
        )
        require(
            not any(a["mount"] == mount or a["name"].casefold() == name.casefold() for a in out),
            f"{field}: duplicate name or mount",
        )
        out.append(
            dict(
                id=f"vol{i}",
                name=name,
                mount=mount,
                role=text(v.get("role", "Storage"), field + ".role", 32),
                summary=boolean(v.get("summary", True), field + ".summary"),
                **thresholds(v, defaults),
            )
        )
    return out


def load(path):
    path = Path(path).resolve()
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        location = re.search(r"line \d+, column \d+", str(exc))
        raise ConfigError(
            "Cannot read config. Run ./shellves init or pass --config."
            if isinstance(exc, OSError)
            else "Invalid TOML" + (" at " + location.group() if location else "")
        ) from None
    table(
        data,
        "title theme motion logo wallpaper app_layout server telemetry widgets apps volumes",
        "root",
    )
    server = data.get("server", {})
    table(server, "host allow", "server")
    hostname = host(server.get("host", "localhost"))
    allow = networks(server.get("allow", ["127.0.0.1/32", "::1/128"]))
    t = data.get("telemetry", {})
    table(
        t,
        "enabled interfaces host_seconds app_seconds storage_seconds refresh_seconds low_percent low_gib",
        "telemetry",
    )
    interfaces = t.get("interfaces", "auto")
    require(
        interfaces == "auto"
        or (
            isinstance(interfaces, list)
            and 1 <= len(interfaces) <= 32
            and all(
                isinstance(s, str) and re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}", s)
                for s in interfaces
            )
            and len(interfaces) == len(set(interfaces))
        ),
        'interfaces must be "auto" or a list of unique interface names',
    )
    timing = {
        key: integer(t.get(key, d), key, minimum, maximum)
        for key, d, minimum, maximum in [
            ("host_seconds", 5, 1, 60),
            ("app_seconds", 10, 5, 600),
            ("storage_seconds", 60, 15, 3600),
            ("refresh_seconds", 10, 2, 300),
        ]
    }
    w = data.get("widgets", {})
    table(w, " ".join(WIDGETS), "widgets")
    widgets = {k: boolean(w.get(k, k not in OPTIONAL), "widgets." + k) for k in WIDGETS}
    policy = thresholds(t, dict(low_percent=5, low_gib=25))
    return dict(
        title=display_title(data, hostname),
        app_layout=choice(data.get("app_layout", "pages"), ("pages", "scroll"), "app_layout"),
        theme=choice(data.get("theme", "dusk"), ("dusk", "midnight", "lagoon"), "theme"),
        motion=boolean(data.get("motion", True), "motion"),
        host=hostname,
        allow=allow,
        logo=image(path.parent, data.get("logo"), "logo"),
        wallpaper=image(path.parent, data.get("wallpaper"), "wallpaper"),
        apps=applications(data.get("apps"), path.parent, hostname),
        volumes=volumes(data.get("volumes", []), policy),
        enabled=boolean(t.get("enabled", False), "telemetry.enabled"),
        widgets=widgets,
        interfaces=interfaces,
        **timing,
    )


def sources(cfg):
    """Public keys and display labels. Filesystem paths never belong in the site."""
    w = cfg["widgets"]
    out = {
        key: name
        for key, name in [
            ("cpu", "CPU"),
            ("memory", "Memory"),
            ("temperature", "CPU temperature"),
            ("swap", "Swap"),
            ("pressure", "Resource pressure"),
            ("network", "Host traffic"),
            ("uptime", "Uptime"),
        ]
        if w[key]
    }
    if w["storage"]:
        out.update((v["id"], v["name"]) for v in cfg["volumes"])
    if w["apps"]:
        for app in cfg["apps"]:
            kind = app["integration"]
            if kind != "link":
                out[kind] = app["name"]
                if kind == "transmission":
                    out["torrents"] = app["name"] + " queue"
    return out
