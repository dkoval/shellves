# Shellves

Shellves v0.1.0 is a self-hosted dashboard. Python 3.11+ builds a static launcher. An optional Linux service collects local readings. Demo and preview default to `127.0.0.1:8090`.

## Local commands

From the repository root in a POSIX shell, run the commands you need.

```sh
./setup.sh            # Create missing shellves.toml, validate and build offline
./shellves check        # Validate config and assets
./shellves build        # Export the static launcher to output/site/
./shellves demo         # Serve synthetic readings and placeholder links
./shellves preview      # Serve the local static launcher with real links
python3 -B -m unittest discover -s tests -p 'test_*.py'
```

Stop either server with Control-C before starting the other, or pass `--port 0` for a free port. For interactive configuration, run `./shellves init --wizard` before setup creates the file.

Browser tests need Node 24, Chromium and WebKit. See [development](docs/development.md) for dependency installation, `npm run verify`, isolated Linux checks and optional artwork generation.

## Where to make changes

| Files | Role |
| --- | --- |
| `shellves`, `core/wizard.py` | Route CLI commands and generate starter TOML. |
| `examples/`, `core/config.py` | Provide sample settings and validate input. |
| `core/render.py`, `web/` | Render HTML and assets, protect edited builds and generate native nginx configuration. |
| `core/demo.py` | Serve loopback previews and synthetic snapshots. |
| `core/native.py`, `deploy/shellves.service` | Manage versioned Linux releases and the systemd collector. |
| `core/host.py`, `core/adapters.py` | Read host counters and extract public measurements from loopback APIs. |
| `core/collector.py`, `core/daemon.py` | Schedule collection and publish snapshots. |
| `tests/` | Exercise the CLI, configuration, privacy, rendering and deployment. |

## Data and deployment

- Keep the runtime on the Python standard library. The static export omits telemetry. In native mode, browsers read a shared snapshot through nginx. See the [schema](docs/telemetry.md).
- Edit [TOML settings](docs/configuration.md) or source files. A rebuild stops if generated files have been edited. Use `./shellves build --output output/alternate` for a separate export.
- Keep personal settings, credentials and snapshots out of Git. Use the demo for screenshots and follow the [privacy model](docs/privacy.md).
- Only Docker Compose uses the optional `.env` settings in [.env.example](.env.example). They set the bind address and port for the static container.
- Native installation changes the current Linux host. See the [runbook](docs/install.md#linux-server) before testing on a disposable machine.

See [Contributing](CONTRIBUTING.md) for pull request guidance.
