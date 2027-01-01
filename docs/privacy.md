# Privacy model

Choose a static launcher if visitors should only see links. The native dashboard has no separate login. Everyone with network access allowed by nginx can read the entire snapshot, including activity counts and daemon-session totals. Collapsing a panel does not hide data from a client. Disable the source in the configuration and reinstall to stop publishing it.

## Trust boundaries

- The heading and browser tab use the first label of `server.host` by default. Choose a public-safe `title` if you want to display a different name.
- A static site exposes app names, descriptions, URLs and pictures. The native site exposes destinations when a shortcut is followed. Browser URLs must be safe to share with your intended audience.
- Native nginx checks host, client address, local interface and method. The provided site speaks HTTP. The software does not configure TLS, authentication, routing or port forwarding. Keep it on a trusted network. Inspect any proxy or tunnel that might cause remote clients to appear local.
- The collector reads host counters, filesystem capacity and optionally activity on two loopback APIs. It does not scan media directories. It serves no HTTP requests. Multiple browser tabs can read a single file without triggering app calls.
- Optional credentials are stored outside the web root under a root-only directory. The system service reads them through systemd credentials. They may authorize more than the collector uses. Use the least powerful credential that works. A changed port or RPC path requires re-validation. Revoke a compromised credential in the originating service.
- Artwork, labels, config and the checkout are administrator-controlled inputs. Install only reviewed code and use a trusted config directory. Do not allow untrusted users to modify the checkout used for a privileged install.
- Use only a local Docker builder for private settings. Docker build caches can retain the config even though the final image serves only generated files. The static Compose profile publishes only its web port by default and has no access to the Docker socket or host metrics.

## Before sharing

Use the demo for screenshots. Check the actual files selected by Git, including images and lockfiles. Do not share a real configuration, private hostnames, volume paths, logs, network captures, app credentials or real snapshots. A public code repository and exposing a running dashboard on the internet are separate decisions.
