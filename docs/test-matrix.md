# Verification scope

These checks distinguish local simulation from a system-wide installation.

| Check | Coverage |
| --- | --- |
| Python | Configuration validation, generated HTML, clean CLI setup, wizard cancellation, safe rebuilds, counters, volume identities, app response projection, rejected credentials, timeouts, install and rollback state |
| Browser | Chromium and WebKit with synthetic data, static files with JavaScript disabled, desktop, tablet, phone and short landscape sizes, app ordering, grouped search, 64-link pagination, swipe and resize, scrolling fallback, browser history, direct metric links, conditional widgets, chart selection, keyboard, touch, accessible names, stale data and recovery, focus across polls, initial size, CSP and network isolation |
| Linux | Disposable directory, loopback-only nginx with generated routes, credential-free collector, real kernel counters, Landlock, unit verification and offline enable/disable, switching versions, rollback, forced failure and removal |
| Docker and CI | Compose configuration validation and workflow linting. Running the image requires a Docker engine. Hosted Actions only run after connecting a repository. |

The Linux smoke test uses a separate nginx master and isolated service-manager operations. It does not install a persistent service on the test host. The private dashboard which inspired the project is independent of this distribution. Its credentials, LAN settings, tests against real apps, deployment manifests, release logs and operational history are not bundled.

Run the commands in [development.md](development.md) on your own test target. When validating a native install, use a separate test machine or VM and check that all original nginx sites still answer by name.
