# Telemetry and privacy

The native service aggregates measurements in memory and atomically replaces a single JSON file in /run/shellves. nginx serves the exact location /api/telemetry for GET and HEAD with no-store. There is no collector HTTP listener. The read-only dashboard needs no external requests. Browser refreshes do not change app polling rates.

Version 1 has three top-level fields. The numeric version is 1, generated is a Unix second in UTC, and sources is a map keyed by enabled source. Each entry has a status, a last-success time in Unix seconds or null, and a value or null. The statuses are ok, loading, stale, unavailable and unconfigured. Only a successful measurement can show zero.

| Source | Aggregate |
| --- | --- |
| cpu | busy percentage and recent busy samples |
| memory | used, total and recent used samples in bytes |
| network | rx and tx in bits per second, plus recent samples as ordered [rx, tx] pairs |
| temperature | optional celsius and samples in degrees Celsius |
| swap | optional total and used bytes |
| pressure | optional cpu, memory and io percentages, each from the kernel's 10-second average |
| uptime | whole seconds |
| vol1 … vol24 | total, used and available bytes, plus a low-space flag |
| plex | playing, paused, buffering, other, video, music, transcoding |
| transmission | down and up rates in bytes per second and received and sent bytes for this daemon session |
| torrents | downloading, seeding, queued, stopped and checking |

The CPU uses aggregate /proc/stat deltas excluding idle and iowait. Guest time is already counted. The first sample, negative deltas and zero intervals do not yield a busy percentage. Memory is MemTotal minus MemAvailable. Swap use is SwapTotal minus SwapFree. Nonzero swap usage alone does not establish that the server is short of memory.

Network rates are counter deltas divided by monotonic elapsed time, converted to bits per second. Enabling network measurement includes its recent trend. A change of interfaces, a counter reset or an invalid interval starts a fresh series. The chart reads older snapshots with only rx and tx as a single point.

The CPU, RAM, network and temperature histories each retain at most `ceil(180 / host_seconds)` samples in memory. At five seconds this is 36 points spanning 175 seconds. The chart estimates local times from the newest successful timestamp and the sampling interval. A shorter range changes the visible sample set and the displayed mean and peaks. A gap or a restart can leave fewer points. The browser caps snapshot text at 32 Ki characters.

Temperature reports the hottest valid [Intel package](https://docs.kernel.org/hwmon/coretemp.html) or [AMD Tdie](https://docs.kernel.org/hwmon/k10temp.html) input. Shellves converts millidegrees to Celsius, rejects readings outside 0–150 °C and skips unidentified sensors, Tctl offsets and drives. It publishes only the aggregate. The warm chart color identifies temperature and carries no overheating diagnosis.

[Linux pressure stall information](https://docs.kernel.org/accounting/psi.html) measures how much time at least one task spent waiting for each resource. Shellves reads `some avg10` for CPU, memory and I/O. The percentages can overlap. A CPU can be busy while little work is waiting. Compare pressure with utilization before attributing a slowdown to CPU load. A missing or malformed pressure file makes this group unavailable independently of the other sources.

For each filesystem the collector matches the recorded identity against the mount table, checks the opened directory's device and rechecks after statvfs. It multiplies blocks by f_frsize. Used is total less f_bfree. Available uses f_bavail and excludes space reserved for privileged users. Missing disks never silently become their parent volume.

The two optional API clients can connect only to IPv4 loopback on configured ports. They use small timeouts, at most 1 MiB per body, no redirects and no environment proxies. A 401 or 403 stops retries until service restart. Transient errors back off. The collector reads current [Plex sessions](https://developer.plex.tv/pms/) and never starts playback. A confirmed transcode counts once per playing session. Uncertain transcoding is omitted. Visibility depends on the token's permissions. Transmission uses the [4.1 JSON-RPC protocol](https://github.com/transmission/transmission/blob/4.1.1/docs/rpc-spec.md) with one bounded session challenge retry. Only session_stats and a status-only torrent_get are sent. Queue and paused states are separate.

A frozen snapshot expires even when nginx still answers successfully. The client uses server time and elapsed browser time, aborts timed-out requests, avoids overlap and pauses while hidden. App data, volume data and host counters expire independently. Other sources and the two launch paths keep working if any probe fails. Turn off the relevant source if even aggregate activity should stay private.

No raw responses, display names from upstream services, media paths, file lists or user identifiers are published. The browser does receive the explicitly configured display labels. In static mode it also receives configured destinations directly. Keep sensitive data out of labels, icons, paths in URLs and custom images.
