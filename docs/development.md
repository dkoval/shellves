# Development

Start with `./shellves demo`. Production users do not need the JavaScript toolchain. Python 3.11+ is sufficient to check settings, preview a page or generate a static site.

## Local checks

```sh
python3 -B -m unittest discover -s tests -p 'test_*.py'
```

For browser checks, use Node 24 and the committed npm lockfile. Install matching Chromium and WebKit binaries in the checkout if the Playwright cache is empty.

```sh
npm ci --ignore-scripts --no-fund --no-audit
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.shellves/browsers"
./node_modules/.bin/playwright install chromium webkit
npm run verify
```

The browser suite uses fresh contexts, loopback-only previews, reserved example domains and synthetic readings. It never signs in, plays media or changes a download. Use `node tests/browser.mjs --screenshots` to replace the demonstration screenshots deliberately. Inspect them before committing. Do not capture a real home installation for a public issue or pull request.

On an isolated Linux test host with nginx, systemd tools and setpriv installed, run as an **ordinary user**.

```sh
python3 -B tests/linux.py
```

This tests a disposable nginx master on a free loopback port and the actual sandboxed collector against Linux host counters. It verifies the unit, runs systemctl enable and disable with a temporary offline root, and exercises the version switch, rollback, forced rejection and removal. The test substitutes the live service-manager commands. It does not install a system-wide service or change the machine's existing nginx. For an end-to-end privileged installation use a fresh, disposable Linux VM and follow [the native runbook](install.md#linux-server).

## Layout

| Path | Responsibility |
| --- | --- |
| `shellves` | CLI command routing and diagnostics |
| `core/config.py` | Type, path, host and URL validation. Names and enabled source keys for the public UI |
| `core/wizard.py` | Interactive generation of editable TOML |
| `core/render.py` and `web/` | Escaped HTML, relative assets and the native nginx snippet |
| `web/navigation.js` | Home, Apps and Server destinations, keyboard shortcuts, history and focus |
| `web/directory.js` and `web/directory.css` | Local search, group filters, touch and keyboard paging for five or more apps |
| `web/telemetry.js` | Snapshot validation, interactive server panels and links to individual readings |
| `core/demo.py` | Loopback preview and synthetic snapshots, excluded from the installed service |
| `core/native.py` | Versioned Linux releases, rollback and hidden-input credential management |
| `core/host.py` | Host arithmetic and volume identity |
| `core/adapters.py` | Local read-only integrations and allowlisted response projection |
| `core/collector.py` and `core/daemon.py` | Scheduling, bounded history, sandbox and snapshot replacement |
| `deploy/shellves.service` | Hardened dynamic-user service |
| `art/` | Optional artwork sources, independent of everyday configuration |

## Artwork

The prebuilt art is included. The launcher meshes are generated with Three.js, packaged with their shader and transformed in the browser only on interaction. Use the root developer dependencies and install the isolated artwork dependencies before regenerating them.

```sh
npm ci --prefix art/launchers --ignore-scripts --no-fund --no-audit
npm run art
```

The offline Chromium render supplies matching stills for touch, reduced-motion and no-WebGL devices. The renderer identifies the app by integration, so reordering or adding plain links does not swap symbols. The disk artwork uses the optional Blender script in art/instruments. Its outputs are scratch files. The committed drive images are already optimized for the browser. Review any regenerated assets visually and check the diff. They may change with renderer versions.

For the processor, RAM and network illustrations, run Blender in a separate offline process from the repository root. Choose an unused numeric take for each model. The script keeps the scene and transparent render in `output/instruments`. After inspecting them, pass the three take numbers to the exporter in the same order.

```sh
for model in chip memory network
do
  blender --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 --python art/instruments/chip.py -- "$model" 01
done
node art/instruments/export.mjs 01 01 01
```

The exporter writes the three optimized WebP files in `web/`. Only builds with the corresponding telemetry features copy these illustrations. The browser keeps the charts and interaction controls independent of the images.

## Adding an integration

For a plain shortcut add an app to TOML. No code change is needed. A new measured integration needs a bounded loopback-only client, a projection to explicitly public values, a credential handler, source scheduling, demo fixtures and a matching presentation. Add tests for malformed and empty results, authorization failures, timeouts and private marker values. Keep raw responses and endpoint details out of output. Do not implement arbitrary URL fetches based on browser input.
