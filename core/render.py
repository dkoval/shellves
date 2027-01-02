"""Generate ordinary relative HTML links for static hosting and exact routes for nginx."""

import hashlib
import html
import json
import os
from pathlib import Path
import re
import shutil
from string import Template
import tempfile
from urllib.parse import urlsplit

from .config import ROOT, require, sources

WEB = ROOT / "web"
MARK = b"\n<!-- Shellves build "
ICONS = {
    "cloud": "M7 17.5H6a4 4 0 0 1-.2-8A6.2 6.2 0 0 1 18 10a3.75 3.75 0 0 1 0 7.5h-1M12 20V10m-3.5 3.5L12 10l3.5 3.5",
    "home": "M3 10.5 12 3l9 7.5v8.7q0 1.8-1.8 1.8H4.8Q3 21 3 19.2zM12 21v-9m-4 1 4 4 4-4M7.5 12.5h.2M12 10v.3m4.5 2.2h-.2",
    "file": "M6 3.5h8l5 5V19a2 2 0 0 1-2 2H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1zM14 4v5h5m-10 4h6m-6 4h4",
    "shield": "M12 2.5q5 2.5 8.5 2.7C21 14 18 18.5 12 21.5 6 18.5 3 14 3.5 5.2Q7 5 12 2.5zM8 11.5l3 3 5-5.5",
    "chart": "M3 20h18M5 16v-4m6 4V8m6 8V5M3 7l7-4 4 .5L20 2",
    "branch": "M6 8v8m0-8a2.5 2.5 0 1 1 .01 0M6 21a2.5 2.5 0 1 1 .01 0M18 8a2.5 2.5 0 1 1 .01 0M18 8c0 8-7 4-10 9",
    "activity": "M2 12h5l3-9 4.5 18 2.8-9H22",
    "lock": "M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2zM7.5 10V7a4.5 4.5 0 0 1 9 0v3M12 14v3",
    "book": "M3 5q5-2 9 1q4-3 9-1v15q-5-2-9 0q-4-2-9 0zM12 6v14",
    "folder": "M3 5h7l2 3h9v12H3zM3 10h18",
    "photo": "M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M16 8h.1",
    "music": "M9 17V6l11-2v12M9 17a3 3 0 1 1-3-3h3m11 2a3 3 0 1 1-3-3h3",
    "play": "M6 3l15 9-15 9z",
    "server": "M3 4h18v7H3zM3 13h18v7H3zM7 7h1M7 16h1",
    "globe": "M12 2a10 10 0 1 0 .01 0M2 12h20M12 2q-9 10 0 20q9-10 0-20",
}


def template(filename, **values):
    return (
        Template((WEB / (filename + ".html")).read_text(encoding="utf-8"))
        .substitute(values)
        .strip()
    )


def write(folder, name, text):
    (folder / name).write_text(text, encoding="utf-8")


def strip_indent(text):
    """Omit source indentation in exported HTML and CSS. Keep all line breaks."""
    return re.sub(r"(?m)^[ \t]+", "", text)


def copy(folder, src, alias=None):
    target = alias or src.name
    shutil.copyfile(src, folder / target)
    return target


def card(cfg, app, folder, dynamic, native, demo, *, compact):
    kind = app["integration"]
    custom = app["icon"]
    animated = kind != "link" and not custom and app["symbol"] == "auto"
    style = kind if animated else "generic"
    if custom or animated:
        file = (
            copy(folder, custom, "icon-" + app["slug"] + custom.suffix.lower())
            if custom
            else copy(folder, WEB / (kind + ".webp"))
        )
        lazy = ' loading="lazy"' if compact else ""
        art = f'<img src="{file}" alt="" width="384" height="384"{lazy}>'
        if animated and cfg["motion"]:
            art += '<canvas width="360" height="360"></canvas>'
    elif app["symbol"] == "auto":
        art = "<b>" + html.escape(app["name"][0].upper()) + "</b>"
    else:
        art = '<svg viewBox="0 0 24 24"><path d="' + ICONS[app["symbol"]] + '"/></svg>'
    desc = "desc-" + app["slug"]
    description = html.escape(app["description"])
    if dynamic and kind != "link":
        desc = "plex-status" if kind == "plex" else "transfer-status"
    if desc == "transfer-status":
        activity = template("transfer", description=description)
    else:
        activity = f'<span class="activity" id="{desc}">{description}</span>'
    url = "/" + app["slug"] + "/" if native or demo else app["url"]
    return template(
        "card",
        style=style + (" shortcut" if compact else ""),
        group=html.escape(app["group"]),
        description=description,
        accent=app["accent"],
        art=art,
        url=html.escape(url),
        name=html.escape(app["name"]),
        description_id=desc,
        activity=activity,
    )


def metrics(cfg):
    labels = sources(cfg)
    volumes = cfg["volumes"] if cfg["widgets"]["storage"] else []
    tiles = []
    drives = []
    for volume in volumes:
        args = dict(key=volume["id"], name=html.escape(volume["name"]))
        if volume["summary"]:
            tiles.append(template("volume-summary", **args))
        drives.append(template("volume", role=html.escape(volume["role"]), **args))
    groups = []
    for i in range(0, len(tiles), 2):
        groups.append(
            '<div class="metric-group" role="group" aria-label="Storage">'
            + "".join(tiles[i : i + 2])
            + "</div>"
        )
    settings = dict(
        labels=labels,
        volumes=[v["id"] for v in volumes],
        host=cfg["host_seconds"],
        apps=cfg["app_seconds"],
        disk=cfg["storage_seconds"],
        refresh=cfg["refresh_seconds"],
    )
    flags = {
        k: k in labels
        for k in (
            "cpu",
            "memory",
            "uptime",
            "network",
            "temperature",
            "swap",
            "pressure",
            "plex",
            "transmission",
        )
    }
    flags.update(
        system=any(k in labels for k in ("cpu", "memory", "temperature", "swap", "pressure")),
        apps="plex" in labels or "transmission" in labels,
        storage=bool(volumes),
        chart=any(k in labels for k in ("cpu", "memory", "temperature", "network")),
        pair="swap" in labels or "memory" in labels,
    )
    hidden = {f"show_{k}": "" if v else "hidden" for k, v in flags.items()}
    return template(
        "metrics",
        settings=html.escape(json.dumps(settings, separators=(",", ":"))),
        drives="".join(drives),
        volume_summaries="".join(groups),
        host_group="" if "cpu" in labels or "memory" in labels else "hidden",
        plex_title=html.escape(labels.get("plex", "")),
        transmission_title=html.escape(labels.get("transmission", "")),
        **hidden,
    )


def build(cfg, folder, live, native, demo):
    dynamic = live and bool(sources(cfg))
    logo = (
        copy(folder, cfg["logo"], "brand" + cfg["logo"].suffix.lower())
        if cfg["logo"]
        else copy(folder, WEB / "shellves.svg")
    )
    paper = cfg["wallpaper"]
    wallpaper = (
        copy(folder, paper, "wallpaper" + paper.suffix.lower())
        if paper
        else copy(folder, WEB / "dusk.webp")
    )
    copy(folder, ROOT / "LICENSE", "LICENSE.txt")
    copy(folder, ROOT / "licenses/Geist-OFL.txt")
    for f in ("geist.woff2", "beam.svg", "current.svg"):
        copy(folder, WEB / f)
    css = (WEB / "home.css").read_text(encoding="utf-8").replace("dusk.webp", wallpaper)
    write(folder, "home.css", strip_indent(css))
    if dynamic:
        copy(folder, WEB / "telemetry.js")
        if cfg["widgets"]["cpu"] or cfg["widgets"]["temperature"]:
            copy(folder, WEB / "chip.webp")
        for asset in ("memory", "network"):
            if cfg["widgets"][asset]:
                copy(folder, WEB / (asset + ".webp"))
        if cfg["volumes"] and cfg["widgets"]["storage"]:
            for f in ("drive-ice.webp", "drive-amber.webp"):
                copy(folder, WEB / f)
    cards = [
        card(cfg, app, folder, dynamic and cfg["widgets"]["apps"], native, demo, compact=i >= 2)
        for i, app in enumerate(cfg["apps"])
    ]
    scripts = ["telemetry.js"] if dynamic else []
    # Each link exists once, even before the optional navigation scripts load.
    quick = directory = styles = navigation = ""
    if len(cards) > 2:
        quick = '<nav id="quick" aria-label="More shortcuts">' + "".join(cards[2:4]) + "</nav>"
    if len(cards) > 4:
        styles = '<link rel="stylesheet" href="directory.css">'
        write(
            folder,
            "directory.css",
            strip_indent((WEB / "directory.css").read_text(encoding="utf-8")),
        )
        scripts.append(copy(folder, WEB / "directory.js"))
        directory = template("directory", layout=cfg["app_layout"], cards="".join(cards[4:]))
    if directory or dynamic:
        status = (
            template("status", show_uptime="" if cfg["widgets"]["uptime"] else "hidden")
            if dynamic
            else ""
        )
        navigation = template("navigation", count=len(cards), status=status)
        scripts.append(copy(folder, WEB / "navigation.js"))
    if any("<canvas" in v for v in cards):
        copy(folder, WEB / "launchers.js")
        scripts.append("launchers.js")
    page = template(
        "index",
        title=html.escape(cfg["title"]),
        theme=cfg["theme"] + (" custom" if paper else ""),
        title_size="long" if len(cfg["title"]) > 10 else "",
        motion="" if cfg["motion"] else "still",
        logo=logo,
        wallpaper=wallpaper,
        scripts="\n  ".join(f'<script defer src="{f}"></script>' for f in scripts),
        apps="\n        ".join(cards[:2]),
        extras="has-quick" if quick else "",
        quick=quick,
        styles=styles,
        directory=directory,
        navigation=navigation,
        metrics=metrics(cfg) if dynamic else "",
        demo='<p class="demo">Demo · synthetic readings</p>' if demo else "",
    )
    raw = strip_indent(page).encode()
    (folder / "index.html").write_bytes(raw + MARK + fingerprint(folder, raw) + b" -->\n")


def fingerprint(folder, page):
    h = hashlib.sha256(page)
    for file in sorted(folder.iterdir()):
        if file.name == "index.html":
            continue
        h.update(file.name.encode() + b"\0")
        h.update(hashlib.sha256(file.read_bytes()).digest())
    return h.hexdigest().encode()


def unchanged(folder, files):
    if (
        any(f.is_symlink() or not f.is_file() for f in files)
        or not (folder / "index.html").is_file()
    ):
        return False
    html, separator, footer = (folder / "index.html").read_bytes().rpartition(MARK)
    return bool(separator) and footer == fingerprint(folder, html) + b" -->\n"


def render(cfg, folder, *, live=False, native=False, demo=False):
    """Replace only disposable generated output. Preserve unexpected files."""
    folder = Path(folder).absolute()
    require(not folder.is_symlink(), "Output must not be a symlink")
    if folder.exists():
        require(folder.is_dir(), "Output must be a directory")
        files = list(folder.iterdir())
        if files:
            require(
                unchanged(folder, files),
                "Output is not an unchanged Shellves build. Choose an empty directory with --output.",
            )
    folder.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder.parent) as tmp:
        stage = Path(tmp) / "new"
        stage.mkdir(mode=0o755)
        build(cfg, stage, live, native, demo)
        if folder.exists():
            os.replace(folder, Path(tmp) / "previous")
        try:
            os.replace(stage, folder)
        except OSError:
            if (Path(tmp) / "previous").exists():
                os.replace(Path(tmp) / "previous", folder)
            raise


def site_config(cfg, folder):
    """A trusted local server name, explicit LANs and literal GET redirects only."""
    host = cfg["host"]
    require(re.fullmatch(r"/[A-Za-z0-9_./-]+", str(folder)), "Invalid nginx root")
    nets = "".join(f"    {net} 1;\n" for net in cfg["allow"])
    redirects = []
    for app in cfg["apps"]:
        url = app["url"]
        u = urlsplit(url)
        require(
            not (u.hostname == host and u.scheme == "http" and u.port in (None, 80)),
            "Native destinations must use a separate origin to avoid routing loops",
        )
        redirects.append(f"    location ~ ^/{app['slug']}/?$ {{ return 302 {url}; }}")
    api = (
        ""
        if not cfg["enabled"]
        else """
    location = /api/telemetry {
        alias /run/shellves/snapshot.json;
        disable_symlinks on;
        types { }
        default_type application/json;
        log_not_found off;
        etag off;
        if_modified_since off;
        max_ranges 0;
    }
"""
    )
    return f'''# Managed by Shellves. Edit shellves.toml and rerun install.
geo $remote_addr $shellves_allow_client {{
    default 0;
{nets}}}
geo $server_addr $shellves_allow_interface {{
    default 0;
{nets}}}
map $uri $shellves_caching {{
    default no-cache;
    /api/telemetry no-store;
}}
server {{
    listen 80;
    listen [::]:80;
    server_name {host};
    root {folder};
    access_log off;
    if ($http_host = "") {{ return 404; }}
    if ($host != "{host}") {{ return 404; }}
    if ($shellves_allow_client = 0) {{ return 403; }}
    if ($shellves_allow_interface = 0) {{ return 403; }}
    if ($request_method !~ ^(GET|HEAD)$) {{ return 405; }}
    add_header Content-Security-Policy "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; font-src 'self'; frame-ancestors 'none'; form-action 'none'" always;
    add_header Referrer-Policy no-referrer always;
    add_header X-Content-Type-Options nosniff always;
    add_header Cache-Control $shellves_caching always;
    location = / {{ try_files /index.html =404; }}
    location = /LICENSE.txt {{ try_files /LICENSE.txt =404; }}
    location = /Geist-OFL.txt {{ try_files /Geist-OFL.txt =404; }}
    location ~ ^/[a-z0-9-]+[.](css|woff2|js|webp|svg|png|jpe?g)$ {{ try_files $uri =404; }}
{api}
{chr(10).join(redirects)}
    location / {{ return 404; }}
}}
'''
