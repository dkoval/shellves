# Install Shellves

Choose the smallest setup that meets your needs. A static launcher is enough if you want shortcuts. The native collector adds live readings for the Linux machine that hosts it.

| Mode | Requirements | What it serves |
| --- | --- | --- |
| [Local demo](#local-demo) | Python 3.11+ | A temporary page with synthetic data |
| [Static launcher](#static-launcher) | Python 3.11+ to generate files | Direct links on any static host or from disk |
| [Linux server](#linux-server) | Modern Linux, systemd, nginx and Python 3.11+ | Same-host shortcuts and optional server readings |
| [Docker Compose](#docker-compose) | Docker Engine and Compose v2 | Static launcher on loopback by default |

Use a trusted checkout. Start in its root directory. Commands below assume a POSIX shell. On Windows, run portable commands with `py -3.11 shellves` instead of `./shellves`. The built site requires no package manager or external assets.

## Local demo

```sh
./shellves demo
```

Open [the loopback demo](http://127.0.0.1:8090/). The page is labeled as synthetic. The cards open local placeholder pages. No app, credential, service or network setup is needed. Stop with Control-C. If the port is taken, use `./shellves demo --port 0` and open the printed address.

## Static launcher

On macOS or Linux, `./setup.sh` creates a starter configuration if necessary, checks it and builds the site. Edit `shellves.toml` and rerun `./setup.sh` to apply your changes. For an interactive setup, start with the wizard below before creating a configuration.

For guided setup, run `./shellves init --wizard` and answer the prompts. You can accept the two suggested apps or enter your own links. The wizard never asks for credentials. Review the resulting TOML before sharing the site. If you prefer to edit a sample directly, run this instead.

```sh
./shellves init
```

Edit `shellves.toml` in your editor. Change the server hostname and URLs. Remove the app tables you do not use. Add your own by following [the configuration guide](configuration.md). For a launcher with generic shortcuts use `./shellves init --profile links` in a fresh directory, or `./shellves preview --config examples/links.toml` without creating a config.

```sh
./shellves check
./shellves preview
```

Open [the preview](http://127.0.0.1:8090/). These links are real. Once you are happy, stop the preview with Control-C and run

```sh
./shellves build
```

Open `output/site/index.html` directly or copy **only the contents of output/site** to a static web server. Relative asset URLs let you use a subdirectory. You can also run `./shellves build --config examples/links.toml --output output/links`. Static builds omit telemetry even if you supply a server config. Do not serve the source tree, configuration file, test files or private collector settings.

To update, edit your original TOML and repeat check and build. A fingerprint protects edited output and extra files from replacement. Choose a new empty directory if you have modified the generated site. Keep your previous site until you have tested the replacement. Static removal consists of removing your copy of the generated site.

Keep `LICENSE.txt`, `Geist-OFL.txt` and the embedded Three.js notice in `launchers.js` with the files you distribute. The launcher script is present only when its effects are in use. See the [third-party notices](../NOTICE.md).

## Linux server

Use a machine you administer with systemd as PID 1 and nginx already running. A recent Debian or Ubuntu installation is the intended environment. Live mode uses the distro Python 3.11+ at /usr/bin/python3, util-linux setpriv, udev, systemd credentials and Linux Landlock on x86-64 or AArch64. The service refuses to run without its sandbox. All native operations target the **current machine**. Do not use the installation command on a development laptop or point it at someone else's existing site.

Check prerequisites without installing packages. The installer will not change DNS, firewall or router settings or either app.

```sh
python3 --version
systemctl is-active nginx
./shellves discover
./shellves init --profile server
```

For a guided server configuration, use `./shellves init --profile server --wizard` instead of the plain init command. The starter defaults to localhost and loopback only. Change `server.host` to an unused, locally resolvable name. Set `server.allow` to your own trusted subnets. Keep loopback entries if local checks should work. Both the visitor's address and the destination interface must match. Avoid public-facing reverse proxies. On a shared nginx host, explicitly designate the existing default virtual server. To protect unrelated sites, the installer refuses implicit wildcard defaults on port 80. The generated site listens on port 80 for IPv4 and IPv6 and must be included through /etc/nginx/conf.d/*.conf.

Add one volume per filesystem you actually want to expose. Use exact mount points reported by discover. Remove the system volume table or set `storage = false` under widgets if your root filesystem is unsupported. Virtual machines may need an explicit interface. Supplying an ordinary health or monitoring endpoint as a card URL adds only a link.

```sh
./shellves check
sudo ./shellves doctor
sudo ./shellves install
```

Review the elevated code before running it. Doctor checks the active web server and isolation prerequisites without installing. Install creates a versioned release, pins mount identities and prepares managed links. It tests nginx, checks the effective configuration, verifies a fresh snapshot when enabled, and reloads nginx gracefully. A failed activation attempts to restore the previous release. If the hostname is already configured, choose another name and check your nginx configuration. Shellves does not import, replace or migrate an existing manually managed dashboard.

### Check the result

Open the printed URL on an allowed device. Check both the app destination and the data you have chosen to expose. With the unmodified loopback example these commands should return HTML headers and the aggregate JSON respectively.

```sh
curl --noproxy '*' -I http://localhost/
curl --noproxy '*' -fsS http://localhost/api/telemetry
systemctl is-active shellves.service
```

Use the configured hostname in place of localhost after changing it. The numeric counters need two samples. Wait one host interval for CPU and network rates. The health of one app does not control any link.

### Optional app credentials

Use only on the Linux host and only when everyone allowed to open the dashboard may see aggregate activity. Authentication remains on the apps. Do not type a secret in a shell command, URL, environment file, issue or screenshot.

```sh
sudo ./shellves credentials plex
sudo ./shellves credentials transmission
```

The first command asks for an authorized token using hidden input. See [Plex's token guide](https://support.plex.tv/articles/204059436-finding-an-authentication-token-x-plex-token/). The second asks for the Transmission username and original password. Each helper checks only its configured local endpoint before saving, then restarts only the collector. You can configure one without the other. The stored credentials themselves may have broader permissions than the read-only methods Shellves calls.

Rotate a credential by running its command again. If a port or RPC path changes, supply the credential again. Stored values are bound to their previous endpoint. A rejected login stops retries until service restart. Remove a saved credential while the collector is installed with the corresponding command.

```sh
sudo ./shellves credentials plex --remove
sudo ./shellves credentials transmission --remove
```

### Upgrade, rollback and removal

Keep a backup of your TOML and custom images outside the source checkout. In a trusted new checkout, restore the config and run check, doctor and install. Use the same `--config PATH` on all three commands if the file is elsewhere. Make sure custom image paths are still relative to the config. Retest the shortcuts and verify the snapshot from an allowed device.

```sh
sudo ./shellves rollback
```

Rollback switches to the previous managed version and its associated service. There is no earlier release on the first install. To retire the site entirely, remove saved credentials first if desired and run

```sh
sudo ./shellves uninstall
```

Uninstall disables the managed collector and removes the managed unit and virtual host links. It leaves the versioned program directories and credentials available for deliberate recovery. No system packages are removed. Check nginx and any pre-existing sites afterward.

| Location | Purpose |
| --- | --- |
| `/opt/shellves/releases/<id>/www/` | The only directory served |
| `/opt/shellves/current`, `/opt/shellves/previous` | Selected and previous releases |
| `/etc/nginx/conf.d/shellves.conf` | Managed virtual host link |
| `/etc/systemd/system/shellves.service` | Managed service link when enabled |
| `/etc/shellves/credentials/` | Root-only credential sources |
| `/run/shellves/snapshot.json` | Volatile public snapshot |

## Docker Compose

This mode ships **only the static launcher**. It does not mount host disks or sockets. Host monitoring belongs on the native Linux host. The unprivileged nginx image serves the generated files. No local Python installation is needed for this path.

If you do not have a configuration yet, copy `examples/static.toml` to `shellves.toml` and edit the copy. Put public artwork directly under images/. The Docker build context uses an explicit allowlist. Configuration is visible to the builder, so never put credentials in the TOML. Do not send a private home configuration to a remote builder.

```sh
docker compose config --quiet
docker compose up --build -d
```

Open [the static page](http://127.0.0.1:8090/). Rebuild after changing settings. Use `SHELLVES_PORT` to select another port. `SHELLVES_BIND` selects the local bind address. Only change it if you have verified access restrictions on that host. Run `docker compose down` to remove the container and network.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Cannot read config | Run init from the project root or pass the correct --config path. |
| 403 from nginx | Check both trusted address ranges and the local address the hostname resolves to. |
| Default site appears | Check DNS, server.host and the nginx include. Use the hostname rather than an unrelated IP. |
| No metrics | A static build never includes live readings. On Linux check telemetry.enabled, widget switches and systemctl status shellves. |
| Not configured | Enable the integration and run its hidden-input credential command. |
| Unavailable or stale | Check systemd, the selected mount, loopback API ports and native authentication. Wait through the next measurement cycle. |
| Empty or missing network graph | Confirm which physical or virtual interface carries traffic. Network rates need two good readings. |
| Unknown or unsupported mount | Run discover and use the exact mount point. Do not substitute a parent directory. |
| Linux prerequisites unavailable | Use the portable static launcher. It does not require the service or a supported filesystem. |
