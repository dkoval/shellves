# Configuration reference

Shellves uses a single UTF-8 TOML file. Run `./shellves init` in a writable directory to create `shellves.toml`, or supply `--config PATH`. Use Python 3.11 or newer. The CLI rejects unknown fields, wrong types and unsafe URLs. The collector does not need Node, a database or pip packages.

**Do not store secrets here.** Names, shortcut destinations, public artwork and display labels are visible to visitors. Keep the TOML file outside the web root and out of Git. The compiler emits a separate private configuration for the collector, including pinned mount identities. It passes only display options and the enabled metric keys to the browser.

## Smallest useful file

```toml
[[apps]]
name = "Photos"
url = "https://photos.example.org/"
symbol = "photo"
accent = "mint"
```

Every new `[[apps]]` block adds a card. Reorder the blocks to reorder the page. A plain link does not require an integration. Keep top-level settings above the first table so TOML does not assign them to the last app.

See the [static](../examples/static.toml), [custom links](../examples/links.toml), [Linux server](../examples/server.toml) and [demo](../examples/demo.toml) examples.

## Appearance

| Root key | Default | Meaning |
| --- | --- | --- |
| `title` | Derived from `server.host` | Optional heading and browser tab override, 1–36 characters |
| `theme` | `"dusk"` | `dusk`, `midnight` or `lagoon` |
| `motion` | `true` | Enables the optional pointer and focus effects. The OS reduced-motion setting still wins. |
| `logo` | supplied mark | Local image for the heading and favicon |
| `wallpaper` | supplied ocean artwork | Local background image |

The heading and browser tab use the first label of `server.host` at build time. For example, `media.home.arpa` becomes **Media**. The theme displays the heading in capitals. Omitting the host, using `localhost` or setting an IPv4 address gives the neutral title **Home**. Links containing `{host}` still use the full configured address.

To keep a custom name, set `title = "Media room"` before the first TOML table. If an older starter configuration already sets `title`, remove that line to follow the hostname. Rebuild the static export, restart the preview or rerun the native installation to apply changes.

For `logo`, `wallpaper` or a custom app `icon`, use a PNG, JPEG or WebP of up to 4 MiB inside the config directory tree. Paths are relative to the file, e.g. `logo = "images/mark.png"`. Images are copied as supplied. Choose public-safe images, strip metadata and check contrast, especially with bright wallpapers. Keep a wide open area behind the heading. The bundled art is optional and can be used without installing the artwork tools.

## App cards

| Key in each `[[apps]]` | Default | Meaning |
| --- | --- | --- |
| `name` | required | Unique accessible link name, up to 40 characters |
| `url` | required | Browser destination. Use an absolute HTTP or HTTPS URL with a plain path. |
| `slug` | derived from name | Native shortcut path. Start with a lowercase ASCII letter, then use lowercase letters, digits or hyphens, up to 48 characters. Reserved names are api, assets and index. |
| `integration` | `"link"` | `link`, `plex` or `transmission`. Each built-in integration may appear once. |
| `accent` | integration color or ice | `ice`, `amber`, `cyan`, `mint`, `rose` or `violet` |
| `symbol` | `"auto"` | `auto` selects the app's 3D emblem or a monogram. Other options are `book`, `photo`, `folder`, `music`, `play`, `server` and `globe`. |
| `icon` | none | Custom image. Takes precedence over the symbol. |
| `description` | Open followed by the app name | Static text under the link. Keep it short. In live mode an enabled app instead shows measured activity or its current state. |
| `api_port` | 32400 or 9091 | Local collector port, only for the corresponding integration. Does not change the browser URL. |
| `rpc_path` | `"/transmission/rpc"` | Transmission only. Absolute path ending in /rpc, e.g. `"/alt/rpc"`. |

You can configure 1–64 cards. The first two built-in types have custom motion. The renderer identifies them by integration, so you can put a plain card first or use just one app.

Use `{host}` as a placeholder for `server.host`, e.g. `http://{host}:32400/web/`. A literal localhost in a link refers to the visitor's device. The client must be able to resolve and reach the destination. URL userinfo, query strings, fragments, percent escapes, variable expansion and parent paths are rejected. For links that require a sign-in, send visitors to the provider's normal login screen. Static builds link directly to the destination. Native builds provide both forms of a fixed temporary redirect, such as /photos and /photos/. Same-origin redirects back to the native site are rejected.

## Network policy

```toml
[server]
host = "panel.home.arpa"
allow = ["127.0.0.1/32", "::1/128"]
```

The example is intentionally loopback-only. For a LAN, provide the DNS name or IPv4 address your clients use, then add your actual trusted local network to the list. Shellves does not set up DNS. The default name is localhost. Both the client and the local nginx interface must be in the allowed networks. Only loopback, private IPv4, IPv6 unique local and link-local ranges are supported. The limits are 1–32 entries. A hostname alone does not provide authorization. The native configuration uses HTTP on port 80. Do not expose it through a public forwarder or trust a proxy which makes outside clients look local.

This policy applies to the generated native nginx site. You control access on any other static host. The Compose launcher binds to loopback by default.

## Live data

Start with `./shellves init --profile server`. Skip this section for a static-only site.

| Key under `[telemetry]` | Default | Accepted values |
| --- | --- | --- |
| `enabled` | false | true or false. Live collection requires the native install. |
| `interfaces` | `"auto"` | Physical interfaces or an explicit list of 1–32 unique names |
| `host_seconds` | 5 | 1–60 |
| `app_seconds` | 10 | 5–600 |
| `storage_seconds` | 60 | 15–3600. Also controls torrent state counts. |
| `refresh_seconds` | 10 | 2–300. Browser wait between completed requests. |
| `low_percent` | 5 | 0–100 percent available |
| `low_gib` | 25 | 0–1048576 GiB available |

Under `[widgets]`, the switches `cpu`, `memory`, `network`, `uptime`, `storage` and `apps` default to true. With telemetry on, enable at least one source. Disabled sources are excluded from collection and the snapshot. Set `apps = false` for plain shortcuts without app probes. A card with no integration is always a plain link. To use one live app and one plain card, set only the first app's integration.

### Optional sensors

Edit the existing `[widgets]` table in your server TOML to opt into any of these readings. Each defaults to false. They share the host sampling interval.

```toml
[widgets]
temperature = true
pressure = true
swap = true
```

| Switch | Where to look | What the host needs |
| --- | --- | --- |
| `temperature` | CPU summary and System → Temp | Readable Intel `coretemp` package or AMD `k10temp` Tdie input |
| `pressure` | System → Resource pressure | Linux PSI counters for CPU, memory and I/O in `/proc/pressure` |
| `swap` | System → Swap | SwapTotal and SwapFree in `/proc/meminfo`. A measured zero capacity displays “No swap”. |

Set a switch back to false to remove it. Each is independent, so disabling CPU activity alone leaves an explicitly enabled temperature sensor visible. Run `./shellves check` and follow the [upgrade procedure](install.md#upgrade-rollback-and-removal). An unavailable sensor leaves the other readings and links usable. Leave unsupported sensors disabled. No additional packages or device permissions are needed.

## Storage

```toml
[[volumes]]
name = "Archive"
mount = "/mnt/archive"
role = "Backups"
summary = true
low_percent = 8
low_gib = 40
```

Add up to 24 exact mounted filesystems. Run `./shellves discover` locally on the Linux host and copy only the entries you want. Names must be unique and at most 24 characters. The optional role is up to 32 characters. Override either warning threshold per volume. A warning appears when either limit is reached. Set a limit to zero to warn only at zero for that limit. The `summary` flag defaults to true. If false, a disk still appears in details, the snapshot and low-space warnings. Remove its table to stop measuring it.

Use local ext4, exFAT, XFS, Btrfs, NTFS3 or VFAT filesystems with udev UUIDs. The system root can also be identified by its mount point. Do not use remote, pooled or quota-limited storage unless filesystem-level capacity is the number you intend to display. One entry per identity is allowed. Duplicate mounts and an unavailable requested volume fail setup before switching. If a volume disappears later, it becomes unavailable. Mount the intended disk and reinstall to accept a different UUID. The service never scans media directories.

The network sampler reads physical interfaces automatically. For VMs with no physical NIC visible, select a guest interface explicitly. Avoid adding both a bridge and its member interfaces. The network widget reports bits per second. Transmission reports bytes per second. Details of the individual measurements are in [telemetry.md](telemetry.md).
