# Shellves

**A personal command center for your homelab.**

Organize and launch up to 64 self-hosted apps from one start page. Keep favorites on **Home**, group related apps, and search the **Apps** directory from your phone or desktop.

Build a static dashboard from one TOML file and serve it anywhere you can host HTML. On Linux, you can add read-only monitoring for CPU, memory, network traffic, and storage.

[Try the demo](#try-it-locally) · [Build your launcher](#make-it-yours) · [Choose a deployment](#choose-a-deployment) · [Live monitoring](#how-live-monitoring-works) · [Configuration](docs/configuration.md)

![Shellves Apps view with a search field, group filters, and shortcuts for photos, files, home automation, and other services](docs/apps.webp)

*Kamino is the server name in the [16-app demo](examples/demo.toml).* [Home on desktop](docs/desktop.webp) · [Home on mobile](docs/mobile.webp)

## Try it locally

The demo needs Python 3.11 or newer and uses only the standard library. It runs locally with synthetic readings and placeholder links. You can try it without installing any apps or supplying credentials.

```sh
git clone https://github.com/dkoval/shellves.git
cd shellves
./shellves demo
```

On Windows, run `py -3.11 shellves demo` with the version number of your installed Python.

Open [the demo](http://127.0.0.1:8090/). Press **⌘ K** or **Ctrl K**, type `vault`, and press **Enter** to open the Vaultwarden placeholder. Stop the demo with **Ctrl+C** before starting a preview.

## Make it yours

Start a static launcher with the [four-app example](examples/links.toml). Skip this command if you already have `shellves.toml`. For live readings, follow the [Linux server guide](docs/install.md#linux-server).

```sh
./shellves init --profile links
```

Open `shellves.toml`. The starter includes Books, Photos, Music, and Files. Add a fifth shortcut to enable the searchable directory. Only `name` and `url` are required.

```toml
[[apps]]
name = "Home Assistant"
url = "https://home.example.org/"
group = "Devices"
symbol = "home"
accent = "cyan"
```

Replace the example URLs with your own. Choose a [built-in symbol or custom icon](docs/configuration.md#app-cards) for each app. At the top of the file, you can [change the theme, logo, and wallpaper](docs/configuration.md#appearance). Set `title` to name the dashboard or omit it to use the first part of `server.host`.

Run these commands to validate the configuration, build the static site, and start a local preview.

```sh
./shellves check
./shellves build
./shellves preview
```

Open [the preview](http://127.0.0.1:8090/). These links go to the URLs you configured. After edits, stop the preview and repeat the three commands. The [static setup guide](docs/install.md#static-launcher) also covers the interactive wizard and `./setup.sh`.

## Find an app

**Home** shows up to four shortcuts in configuration order. The first two get full-size cards. Move your favorites to the top of the app list in `shellves.toml`.

**Apps** lists every shortcut once you have five or more. In the example above, select **Devices** to find Home Assistant. Search runs in your browser and checks names, descriptions, and groups across all pages in the selected group.

Swipe between pages, pick a page number, or [switch to continuous scrolling](docs/configuration.md#organize-the-app-directory). With the keyboard, press **↓** from the search box to focus the first result and **Enter** to open it.

![Home with four favorite apps and optional CPU, memory, and storage summaries](docs/desktop.webp)

## Choose a deployment

| Setup | What you get |
| --- | --- |
| [Static launcher](docs/install.md#static-launcher) | Open `output/site/index.html` from disk or publish only the contents of `output/site/`. Python is needed only to build the files. |
| [Docker Compose](docs/install.md#docker-compose) | Serve the static launcher on loopback by default. The container collects no host metrics. |
| [Native Linux](docs/install.md#linux-server) | Serve the dashboard with nginx. Enable the optional systemd service for live readings from this host. |

Shellves bundles its fonts and artwork and runs without a database. Shortcuts work with JavaScript disabled. Search, filters, and live charts use JavaScript.

**Keep the native dashboard on a trusted network.** It has no separate login. Everyone who can reach it can read the enabled metrics. Keep credentials out of TOML and the web root. See the [privacy guide](docs/privacy.md).

## How live monitoring works

With monitoring enabled on Linux, Shellves collects readings even when the dashboard is closed. Each new tab reads the same snapshot without triggering extra requests to your apps.

![Linux metrics and optional app activity feed one collector. Each browser reads the shared JSON snapshot through nginx and draws cards and charts.](docs/telemetry.svg)

1. **The collector** runs as an unprivileged Python service and reads only the sources you enable. By default, it checks host counters every 5 seconds, Plex sessions and Transmission speeds every 10 seconds, and disk space and torrent counts once a minute.
2. **The snapshot** contains aggregate readings, recent samples, and each source’s last successful update time. The collector replaces this JSON file in one step so browsers never read a partial update. Credentials, media titles, and torrent names stay on the server.
3. **Your browser** fetches the snapshot from nginx at `/api/telemetry` on page load and about every 10 seconds while the tab is visible. It flags stale readings and draws the cards and charts locally.

For example, the collector compares successive byte counts to calculate network traffic in bits per second. It keeps about three minutes of samples in memory, so a new tab can plot both directions as soon as it loads.

## Explore server readings

In the demo or on a monitored Linux host, select **Memory** on Home to open its chart, or select a drive to see its capacity breakdown. Open **Server** for all enabled readings.

| View | What you can check |
| --- | --- |
| System | Inspect CPU and memory over one or three minutes. [Opt in](docs/configuration.md#optional-sensors) to CPU temperature, swap, and resource pressure. |
| Network | Compare incoming and outgoing traffic at the same instant, in bits per second. |
| Storage | See used, available, and reserved space. [Set low-space warnings](docs/configuration.md#storage) for each volume. |
| Activity | See Plex playback and transcoding counts, or Transmission transfer speeds, queue counts, and session totals. |

You can monitor the host without connecting any apps. To add activity readings, [connect Plex, Transmission, or both](docs/install.md#optional-app-credentials) on the same Linux host. Other apps work as ordinary links.

![Network chart showing incoming and outgoing traffic on a shared timeline](docs/network.webp)

Point, touch, or use the arrow keys to inspect a sample. Press **End** to return to the newest one. **Reading times** shows when each source last reported successfully.

[See the storage view](docs/volumes.webp) · [Choose widgets and refresh intervals](docs/configuration.md#live-data) · [How measurements work](docs/telemetry.md)

## What’s on your Shellves?

Explore the [example configurations](examples/) or [contribute](CONTRIBUTING.md). The [developer guide](docs/development.md) covers local builds, browser tests, and artwork. See [test coverage](docs/test-matrix.md) and [security reporting](SECURITY.md).

Shellves is available under the [MIT License](LICENSE). Bundled dependencies retain their [third-party notices](NOTICE.md).
