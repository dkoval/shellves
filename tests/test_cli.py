"""Fresh checkout behavior. Keep the fixture independent of project configuration."""

from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CLI = Path(__file__).resolve().parents[1] / "shellves"


class QuickStart(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)

    def cli(self, *args, ok=True):
        p = subprocess.run(
            [sys.executable, "-I", "-B", str(CLI), *args],
            cwd=self.root,
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(p.returncode == 0, ok, p.stderr)
        self.assertNotIn("Traceback", p.stderr)
        return p

    def test_distribution_identity(self):
        self.assertIn("Shellves", self.cli("--help").stdout)
        self.cli("init")
        self.cli("build")
        site = self.root / "output/site"
        page = (site / "index.html").read_text()
        self.assertIn('href="shellves.svg"', page)
        self.assertTrue((site / "shellves.svg").is_file())
        self.assertIn("<title>Home</title>", page)
        self.assertNotIn("Shellves</h1>", page)

    def test_create_build_and_repeat(self):
        self.cli("check", ok=False)
        self.cli("init")
        self.cli("check")
        settings = self.root / "shellves.toml"
        settings.write_text(
            settings.read_text().replace('host = "localhost"', 'host = "studio.example.org"')
        )
        self.cli("init", ok=False)
        self.cli("build")
        self.cli("build")
        html = (self.root / "output/site/index.html").read_text()
        self.assertIn("<title>Studio</title>", html)
        self.assertIn(">Studio</h1>", html)
        self.assertIn("http://studio.example.org:32400/web/", html)
        self.assertNotIn("telemetry.js", html)
        self.assertFalse(any(f.suffix == ".toml" for f in (self.root / "output/site").iterdir()))
        settings.write_text(settings.read_text().replace("studio.example.org", "vault.example.org"))
        self.cli("build")
        self.assertIn(">Vault</h1>", (self.root / "output/site/index.html").read_text())

    def test_wizard_title_tracks_host_by_default(self):
        p = subprocess.run(
            [sys.executable, "-I", "-B", str(CLI), "init", "--profile", "server", "--wizard"],
            cwd=self.root,
            input="\nmedia.home.arpa\n\n\n\n\n",
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertNotIn("title =", (self.root / "shellves.toml").read_text())
        self.cli("build")
        self.assertIn(">Media</h1>", (self.root / "output/site/index.html").read_text())

    def test_bad_config_does_not_echo_input(self):
        (self.root / "shellves.toml").write_text(
            '[[apps]]\nname="Example"\nurl="https://example.org/"\npassword="DO_NOT_ECHO"'
        )
        result = self.cli("build", ok=False)
        self.assertNotIn("DO_NOT_ECHO", result.stderr)
        self.assertNotIn("DO_NOT_ECHO", result.stdout)

    def test_telemetry_not_in_static_output(self):
        self.cli("init", "--profile", "server")
        self.cli("check")
        self.cli("build", "--output", "dist")
        self.assertNotIn("api/telemetry", (self.root / "dist/index.html").read_text())

    def test_setup_wizard(self):
        p = subprocess.run(
            [sys.executable, "-I", "-B", str(CLI), "init", "--wizard"],
            cwd=self.root,
            input="Media room\ntv.home.arpa\nlagoon\n\nn\nBooks\nhttps://books.example.org/\n\n",
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(p.returncode, 0, p.stderr)
        self.cli("check")
        self.cli("build")
        page = (self.root / "output/site/index.html").read_text()
        self.assertIn("Media room", page)
        self.assertIn("http://tv.home.arpa:32400/web/", page)
        self.assertNotIn("transmission.webp", page)
        self.assertIn("https://books.example.org/", page)

    def test_wizard_cancel(self):
        p = subprocess.run(
            [sys.executable, "-I", "-B", str(CLI), "init", "--wizard"],
            cwd=self.root,
            input="",
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(p.returncode, 0)
        self.assertFalse((self.root / "shellves.toml").exists())
        self.assertNotIn("Traceback", p.stderr)
