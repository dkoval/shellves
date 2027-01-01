# Shellves

**A personal command center for your homelab.**

Shellves puts your self-hosted apps and server stats on one page. Check whether Plex is transcoding, see how fast Transmission is transferring data and find out how much space is left on each drive. Select an app card to open it.

Start with a static launcher. Add read-only monitoring on Linux when you need it. Shellves serves its own assets, needs no database and keeps shortcuts usable with JavaScript disabled.

![Shellves showing Plex and Transmission shortcuts, CPU, memory and disk usage on a demo host](docs/desktop.webp)

*The demo shows a server named Kamino. Your heading comes from your configured hostname.* [Mobile view](docs/mobile.webp) · [Configuration](docs/configuration.md) · [Install and recover](docs/install.md)

## Try it locally

Clone this repository or extract the source archive. Open the project directory and run the demo with Python 3.11 or newer.

```sh
./shellves demo
```

Open [the local demo](http://127.0.0.1:8090/). The demo uses synthetic readings and local placeholder links. It needs no credentials, elevated privileges or package installs. Stop with Control-C. On Windows, use `py -3.11 shellves demo`.

## Explore server details

Select **Memory** to go straight to its history. Select the same summary again to close the panel. You can also open **Server details** and use the arrow keys to switch sections.

| Section | What to look for |
| --- | --- |
| System | Compare CPU activity, memory use and CPU temperature over one or three minutes. Check memory, swap and time spent waiting for CPU, memory or I/O. |
| Network | Inspect incoming and outgoing traffic at the same instant. Solid and dashed lines share a scale in bits per second. |
| Storage | Select a drive to compare used, available and reserved space. Amber and a text warning identify low space. |
| Apps | Select a ring segment or its legend row to see its share of the total. Transcoding is a subset of playing sessions. |

![Incoming and outgoing traffic on a shared timeline, using synthetic readings](docs/network.webp)

Point, touch or use the arrow keys on a chart to inspect a sample. **End** returns to the latest reading. Open **Last successful readings** to check freshness. Temperature, swap and resource pressure are [opt-in on Linux](docs/configuration.md#optional-sensors).

## Make it yours

For guided setup, run `./shellves init --wizard` before your first build. Skip the wizard to start with the supplied Plex and Transmission shortcuts. For live host metrics, follow the [Linux server instructions](docs/install.md#linux-server) in a fresh checkout instead.

To build and preview a static launcher on macOS or Linux, run

```sh
./setup.sh
./shellves preview
```

Setup creates `shellves.toml` only if missing, validates it and builds `output/site/index.html` offline. The [preview](http://127.0.0.1:8090/) uses your actual links. Stop it, edit `shellves.toml` and rerun `./setup.sh` to rebuild. You can also [run each step manually](docs/install.md#static-launcher).

Set `server.host` to the address your devices use. For example, the configuration below displays **Harbor** above the app cards and in the browser tab. Leave the optional top-level `title` unset to follow hostname changes.

```toml
theme = "lagoon"

[server]
host = "harbor.home.arpa"

[[apps]]
name = "Photos"
url = "https://photos.example.org/"
symbol = "photo"
accent = "mint"
```

Replace the example URL with a destination your browser can reach. Use `integration = "plex"` or `integration = "transmission"` to get a built-in 3D symbol and optional live app measurements. Other apps use a monogram, a built-in symbol, or your own image.

## Choose a deployment

| Goal | Start here |
| --- | --- |
| Simple links on any host | Run `./shellves build`. Open `output/site/index.html` or copy only that folder to your static host. |
| Live CPU, RAM, network, storage and app data | Start with `./shellves init --profile server` in a fresh checkout. Read the [native installation guide](docs/install.md#linux-server) before using sudo. |
| Static page in a container | [Docker Compose](docs/install.md#docker-compose) serves the launcher on loopback by default. It does not collect host metrics. |

Only the native installation reads your Linux machine. It uses nginx, a sandboxed systemd service and Python's standard library. The default configuration limits access to loopback. Moving it onto your LAN makes the aggregate readings visible to anyone allowed to reach the site. Keep credentials outside TOML and outside the web root. See [privacy](docs/privacy.md).

## What’s on your Shellves?

Start with the [media server example](examples/server.toml) or build a [shelf of custom shortcuts](examples/links.toml). You choose which apps and measurements appear.

- Set a name, theme, logo and background. Custom images stay local. The built-in 3D effect responds to hover or keyboard focus, with still images for touch, reduced motion and devices without WebGL.
- Add, remove or reorder shortcuts. The native site supports stable redirect paths. Static exports use the configured destinations directly.
- Choose CPU, RAM, traffic, uptime, volumes and app panels independently. Use physical-interface discovery or an explicit interface list.
- Set global and per-volume warning thresholds. Inspect used, available and reserved capacity. Each volume is checked against its filesystem identity.
- Change collection and display intervals. Opening a second tab does not generate another stream of app requests. Optional app credentials can be disabled or rotated independently.

![Drive capacity comparison and reserved space breakdown using synthetic data](docs/volumes.webp)

[Example configurations](examples/) · [Measurement schema](docs/telemetry.md) · [Developer guide](docs/development.md) · [Test coverage](docs/test-matrix.md)

## Contributing and licensing

See [Contributing](CONTRIBUTING.md) for development and testing, and [Security](SECURITY.md) for private vulnerability reports. Shellves's own work is available under the [MIT License](LICENSE). Bundled dependencies retain their [third-party notices](NOTICE.md).
