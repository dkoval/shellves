"""Portable deployment checks for hostname conflicts and untrusted default routes."""

from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from core import native
from core.config import load, ConfigError


class Guardrails(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.layout = native.Layout(Path(td.name))
        self.config = load("examples/server.toml")
        self.includes = "include /etc/nginx/conf.d/*.conf;\n"

    def test_existing_name(self):
        with patch.object(
            native,
            "command",
            return_value=self.includes
            + "server { listen 80 default_server; server_name LOCALHOST; }",
        ):
            with self.assertRaises(ConfigError):
                native.check_nginx(self.config, self.layout)

    def test_implicit_default_site(self):
        with patch.object(
            native,
            "command",
            return_value=self.includes + "server { listen 80; server_name existing.example.org; }",
        ):
            with self.assertRaises(ConfigError):
                native.check_nginx(self.config, self.layout)

    def test_new_site_compatible(self):
        with patch.object(
            native,
            "command",
            return_value=self.includes + "server { listen 80 default_server; server_name _; }",
        ):
            native.check_nginx(self.config, self.layout)
