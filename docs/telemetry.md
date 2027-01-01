# Telemetry and privacy

The native service aggregates measurements in memory and atomically replaces a single JSON file in /run/shellves. nginx serves the exact location /api/telemetry for GET and HEAD with no-store. There is no collector HTTP listener. The read-only dashboard needs no external requests. Browser refreshes do not change app polling rates.

Version 1 has three top-level fields. The numeric version is 1, generated is a Unix second in UTC, and sources is a map keyed by enabled source. Each entry has a status, a last-success time in Unix seconds or null, and a value or null. The statuses are ok, loading, stale, unavailable and unconfigured. Only a successful measurement can show zero.

| Source | Aggregate |
| --- | --- |
| cpu | busy percentage and recent busy samples |
| memory | used, total and recent used samples in bytes |
| network | rx and tx in bits per second |
| uptime | whole seconds |
| vol1 … vol24 | total, used and available bytes, plus a low-space flag |
| plex | playing, paused, buffering, other, video, music, transcoding |
| transmission | down and up rates in bytes per second and received and sent bytes for this daemon session |
| torrents | downloading, seeding, queued, stopped and checking |

The CPU uses aggregate /proc/stat deltas excluding idle and iowait. Guest time is already counted. The first sample, negative deltas and zero intervals do not yield a busy percentage. Memory is MemTotal minus MemAvailable. Network rates are counter deltas divided by monotonic elapsed time. The CPU and RAM buffers cover roughly three minutes. The plotted points use the configured sample interval. The chart estimates age relative to the newest valid sample.

For each filesystem the collector matches the recorded identity against the mount table, checks the opened directory's device and rechecks after statvfs. It multiplies blocks by f_frsize. Used is total less f_bfree. Available uses f_bavail and excludes space reserved for privileged users. Missing disks never silently become their parent volume.

The two optional API clients can connect only to IPv4 loopback on configured ports. They use small timeouts, at most 1 MiB per body, no redirects and no environment proxies. A 401 or 403 stops retries until service restart. Transient errors back off. The collector reads current [Plex sessions](https://developer.plex.tv/pms/) and never starts playback. A confirmed transcode counts once per playing session. Uncertain transcoding is omitted. Visibility depends on the token's permissions. Transmission uses the [4.1 JSON-RPC protocol](https://github.com/transmission/transmission/blob/4.1.1/docs/rpc-spec.md) with one bounded session challenge retry. Only session_stats and a status-only torrent_get are sent. Queue and paused states are separate.

A frozen snapshot expires even when nginx still answers successfully. The client uses server time and elapsed browser time, aborts timed-out requests, avoids overlap and pauses while hidden. App data, volume data and host counters expire independently. Other sources and the two launch paths keep working if any probe fails. Turn off the relevant source if even aggregate activity should stay private.

No raw responses, display names from upstream services, media paths, file lists or user identifiers are published. The browser does receive the explicitly configured display labels. In static mode it also receives configured destinations directly. Keep sensitive data out of labels, icons, paths in URLs and custom images.
