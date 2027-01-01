"""Generate ordinary TOML, never request a credential."""

import json
from .config import ConfigError, applications, choice, host, text, require, ROOT


def ask(prompt, default="", validate=lambda s: s):
    while True:
        reply = input(prompt + (f" [{default}]" if default else "") + ": ").strip() or default
        try:
            return validate(reply)
        except ConfigError as exc:
            print(exc)


def yes(label):
    reply = ask(
        label + " (Y/n)", "y", lambda s: choice(s.lower(), ("y", "yes", "n", "no"), "Answer")
    )
    return reply in ("yes", "y")


def quote(value):
    return json.dumps(value, ensure_ascii=False)


def generate(profile, base):
    print("Press Return for defaults. Use public labels and URLs only. No credentials.")
    title = ask(
        "Custom title (Return to use the hostname)",
        validate=lambda s: text(s, "Name", 36) if s else "",
    )
    hostname = ask("Hostname or IPv4 address your browsers will use", "localhost", host)
    theme = ask(
        "Theme (dusk, midnight or lagoon)",
        "dusk",
        lambda s: choice(s, ("dusk", "midnight", "lagoon"), "Theme"),
    )
    cards = []
    if profile != "links":
        for name, path in [("Plex", ":32400/web/"), ("Transmission", ":9091/transmission/web/")]:
            if yes("Include " + name):
                cards.append(dict(name=name, url="http://{host}" + path, integration=name.lower()))
    while len(cards) < 64:
        label = ask("Additional app name (Return to finish)" if cards else "App name")
        if not label and cards:
            break
        if not label:
            print("Add at least one shortcut.")
            continue

        def add(url):
            item = dict(name=label, url=url)
            applications([*cards, item], base, hostname)
            return item

        # Invalid or duplicate labels can be corrected before asking for a URL.
        try:
            applications([*cards, dict(name=label, url="https://example.org/")], base, hostname)
        except ConfigError as exc:
            print(exc)
            continue
        cards.append(ask("Destination URL", validate=add))
    lines = [f"title = {quote(title)}"] if title else []
    lines += [
        f"theme = {quote(theme)}",
        "",
        "[server]",
        f"host = {quote(hostname)}",
    ]
    if profile == "server":
        print("Live telemetry will use loopback only. Review server.allow before installing.")
        lines += [
            'allow = ["127.0.0.1/32", "::1/128"]',
            "",
            "[telemetry]",
            "enabled = true",
            'interfaces = "auto"',
        ]
    for card in cards:
        lines += ["", "[[apps]]", *[k + " = " + quote(v) for k, v in card.items()]]
    if profile == "server":
        lines += ["", "[[volumes]]", 'name = "System"', 'mount = "/"']
    return ("\n".join(lines) + "\n").encode()


def create(path, profile, interactive=False):
    require(
        not path.exists() and not path.is_symlink(),
        "Config already exists. Edit it or choose --config FILE.",
    )
    data = (
        generate(profile, path.resolve().parent)
        if interactive
        else (ROOT / "examples" / (profile + ".toml")).read_bytes()
    )
    with path.open("xb") as f:
        f.write(data)
    print(f"Created {path}. Review the settings, then run ./shellves check.")
