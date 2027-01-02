import tempfile
import unittest
from pathlib import Path

from core.config import load, ConfigError
from core.render import render, site_config


class ConfigTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "settings.toml"
        self.out = self.root / "site"

    def config(self, text):
        self.source.write_text(text)
        return load(self.source)

    def test_title_from_configured_host(self):
        for hostname, title in (
            ("studio.home.arpa", "Studio"),
            ("DeN-02.Example.Org", "Den-02"),
            ("vault", "Vault"),
            ("w" * 63 + ".example.org", "W" + "w" * 62),
            ("localhost", "Home"),
            ("192.0.2.10", "Home"),
        ):
            with self.subTest(host=hostname):
                cfg = self.config(
                    f'[server]\nhost="{hostname}"\n[[apps]]\nname="Files"\nurl="https://{{host}}:8443/"'
                )
                self.assertEqual(cfg["title"], title)
                self.assertEqual(cfg["apps"][0]["url"], f"https://{hostname.lower()}:8443/")
                render(cfg, self.out, native=True)
                page = (self.out / "index.html").read_text()
                self.assertIn(f"<title>{title}</title>", page)
                self.assertIn(f">{title}</h1>", page)
                if "." in hostname:
                    self.assertNotIn(hostname.lower(), page.lower())

    def test_explicit_title_overrides_hostname(self):
        cfg = self.config(
            'title="Movies & TV"\n[server]\nhost="studio.example.org"\n'
            '[[apps]]\nname="Movies"\nurl="https://movies.example.org/"'
        )
        render(cfg, self.out)
        page = (self.out / "index.html").read_text()
        self.assertIn("<title>Movies &amp; TV</title>", page)
        self.assertIn(">Movies &amp; TV</h1>", page)
        self.assertNotIn("Studio", page)

    def test_minimal_portable(self):
        c = self.config('[[apps]]\nname="My library"\nurl="https://library.example.org/web/"')
        render(c, self.out)
        html = (self.out / "index.html").read_text()
        self.assertIn('href="https://library.example.org/web/"', html)
        self.assertIn("My library", html)
        self.assertNotIn("telemetry.js", html)
        self.assertNotIn('href="/', html)
        self.assertNotIn('src="/', html)
        self.assertNotIn("Plex", html)
        self.assertFalse((self.out / "telemetry.js").exists())

    def test_escaping_validation(self):
        c = self.config(
            'title="A & B"\n[[apps]]\nname="Media & Docs"\nurl="https://example.org/docs"'
        )
        render(c, self.out)
        text = (self.out / "index.html").read_text()
        self.assertIn("A &amp; B", text)
        self.assertIn("Media &amp; Docs", text)
        for url in [
            "javascript:1",
            "//example.org",
            "http://user:pass@example.org",
            "https://example.org/a;b",
            "https://example.org/?token=test",
            "https://example.org/$host",
            "https://example.org:90000/",
            "/relative",
            "ftp://example.org",
        ]:
            with self.subTest(url=url), self.assertRaises(ConfigError):
                self.config(f'[[apps]]\nname="A"\nurl="{url}"')

    def test_unsafe_config(self):
        text = '[[apps]]\nname="A"\nurl="http://example.org"\n'
        for extra in [
            'slug="../"',
            'slug="api"',
            'slug="index.html"',
            "foo=1",
            'password="private"',
            'icon="../picture.png"',
            'integration="unknown"',
            'accent="red;bad"',
        ]:
            with self.subTest(extra=extra), self.assertRaises(ConfigError):
                self.config(text + extra)
        for extra in [
            '[server]\nallow=["0.0.0.0/0"]',
            '[server]\nhost="test; listen 234;"',
            "[telemetry]\nhost_seconds=0",
            '[telemetry]\nenabled="no"',
            '[telemetry]\ninterfaces=["../path"]',
            "[widgets]\nnetwork=1",
        ]:
            with self.subTest(extra=extra), self.assertRaises(ConfigError):
                self.config(text + extra)
        with self.assertRaises(ConfigError):
            self.config(text + text)

    def test_native_dynamic(self):
        c = self.config("""title = "Studio"
[server]
host = "studio.example.org"
allow = ["127.0.0.1/32"]
[telemetry]
enabled = true
[widgets]
cpu = false
[[apps]]
name = "Video"
url = "http://{host}:32400/web/"
integration = "plex"
slug = "watch"
[[apps]]
name = "Music"
url = "https://music.example.org"
[[volumes]]
name = "Films"
mount = "/mnt/private-mount"
""")
        render(c, self.out, live=True, native=True)
        text = (self.out / "index.html").read_text()
        self.assertIn('href="/watch/"', text)
        self.assertIn("Films", text)
        self.assertNotIn("private-mount", text)
        cfg = site_config(c, "/srv/site")
        self.assertIn("return 302 http://studio.example.org:32400/web/", cfg)
        self.assertIn("location = /api/telemetry", cfg)
        self.assertIn("allow", cfg.lower())
        self.assertNotIn("proxy_pass", cfg)

    def test_refuse_unowned_output(self):
        self.out.mkdir()
        (self.out / "keep.txt").write_text("kept")
        with self.assertRaises(ConfigError):
            render(self.config('[[apps]]\nname="A"\nurl="https://example.org"'), self.out)
        self.assertEqual((self.out / "keep.txt").read_text(), "kept")

    def test_existing_build_preserves_unmanaged_files(self):
        c = load("examples/static.toml")
        render(c, self.out)
        render(c, self.out)
        extra = self.out / "unrelated.html"
        extra.write_text("keep this")
        with self.assertRaises(ConfigError):
            render(c, self.out)
        self.assertEqual(extra.read_text(), "keep this")

    def test_existing_build_preserves_local_edits(self):
        c = load("examples/static.toml")
        render(c, self.out)
        page = self.out / "index.html"
        page.write_text(page.read_text().replace(f"{c['title']}</title>", "Edited</title>"))
        with self.assertRaises(ConfigError):
            render(c, self.out)
        self.assertIn("Edited</title>", page.read_text())

    def test_static_images_are_copied(self):
        src = Path("web/plex.webp")
        (self.root / "icon.webp").write_bytes(src.read_bytes())
        cfg = self.config("""title="Home"
wallpaper="icon.webp"
logo="icon.webp"
[[apps]]
name="Photos"
url="https://photos.example.org"
icon="icon.webp"
""")
        render(cfg, self.out)
        html = (self.out / "index.html").read_text()
        self.assertIn("icon-photos.webp", html)
        self.assertNotIn(str(self.root), html)
        self.assertIn("wallpaper.webp", (self.out / "home.css").read_text())
        self.assertFalse((self.out / "dusk.webp").exists())

    def test_destination_cannot_redirect_to_itself(self):
        c = self.config('[[apps]]\nname="Mine"\nurl="http://localhost/mine/"')
        with self.assertRaises(ConfigError):
            site_config(c, "/site")

    def test_directory_keeps_each_link_once_in_portable_and_native_html(self):
        apps = "".join(
            f'[[apps]]\nname="App {i}"\nurl="https://library.example.org/{i}"\n' for i in range(64)
        )
        cfg = self.config('app_layout="scroll"\n' + apps + """group='Art & "Music" <3'""")
        for native in (False, True):
            render(cfg, self.out, live=native, native=native)
            page = (self.out / "index.html").read_text()
            self.assertIn('data-group="Art &amp; &quot;Music&quot; &lt;3"', page)
            self.assertIn('data-layout="scroll"', page)
            for i in range(64):
                dest = f"/app-{i}/" if native else f"https://library.example.org/{i}"
                self.assertEqual(page.count(f'href="{dest}"'), 1)
            for asset in ("navigation.js", "directory.js", "directory.css"):
                self.assertTrue((self.out / asset).exists())
                self.assertIn(f'"{asset}"', page)
            self.assertEqual((self.out / "telemetry.js").exists(), native)
            if native:
                self.assertNotIn("library.example.org", page)
        with self.assertRaises(ConfigError):
            self.config(apps + '[[apps]]\nname="Overflow"\nurl="https://example.org/"')

    def test_small_launchers_skip_directory_assets(self):
        cfg = load("examples/links.toml")
        render(cfg, self.out)
        self.assertNotIn("directory.js", (self.out / "index.html").read_text())
        self.assertFalse((self.out / "navigation.js").exists())
        self.assertFalse((self.out / "directory.css").exists())

    def test_fifth_app_adds_directory_without_metrics(self):
        cfg = self.config(
            "".join(
                f'[[apps]]\nname="App {i}"\nurl="https://app{i}.example.org/"\n' for i in range(5)
            )
        )
        render(cfg, self.out)
        page = (self.out / "index.html").read_text()
        self.assertIn('data-layout="pages"', page)
        self.assertIn('src="navigation.js"', page)
        self.assertIn('src="directory.js"', page)
        self.assertNotIn("telemetry.js", page)
        self.assertNotIn('id="metrics"', page)

    def test_group_and_layout_validation(self):
        app = '[[apps]]\nname="A"\nurl="https://example.org/"\n'
        for invalid in ('" "', "12", '" A"', '"A\\nB"', '"' + "A" * 25 + '"'):
            with self.subTest(group=invalid), self.assertRaises(ConfigError):
                self.config(app + "group=" + invalid)
        with self.assertRaises(ConfigError):
            self.config('app_layout="invalid"\n' + app)
        self.assertEqual(self.config(app)["app_layout"], "pages")

    def test_numeric_app_name(self):
        c = self.config('[[apps]]\nname="3D printer"\nurl="https://prints.example.org/"')
        self.assertEqual(c["apps"][0]["slug"], "app-3d-printer")

    def test_static_export_keeps_licenses(self):
        render(load("examples/static.toml"), self.out)
        self.assertEqual((self.out / "LICENSE.txt").read_bytes(), Path("LICENSE").read_bytes())
        self.assertEqual(
            (self.out / "Geist-OFL.txt").read_bytes(), Path("licenses/Geist-OFL.txt").read_bytes()
        )
        self.assertIn("three.js authors", (self.out / "launchers.js").read_text(encoding="utf-8"))
