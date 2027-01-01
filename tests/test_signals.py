"""Opt-in signals, reset boundaries and bounded public data."""

import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from core import host, collector, demo
from core.config import load, sources
from core.render import render


class Signals(unittest.TestCase):
    def test_artwork_and_demo_separation(self):
        cfg = load("examples/server.toml")
        cfg["interfaces"] = ["PRIVATE_MARKER"]
        hardware = {"chip.webp", "memory.webp", "network.webp"}
        with tempfile.TemporaryDirectory() as td:
            dest = Path(td, "site")
            for enabled, expected in [
                ({"temperature"}, {"chip.webp"}),
                ({"network"}, {"network.webp"}),
                ({"memory"}, {"memory.webp"}),
                ({"pressure", "swap"}, set()),
            ]:
                cfg["widgets"] = {k: k in enabled for k in cfg["widgets"]}
                render(cfg, dest, live=True, native=True)
                self.assertEqual(hardware & {p.name for p in dest.iterdir()}, expected)
                page = (dest / "index.html").read_text()
                self.assertNotIn("synthetic readings", page)
                self.assertNotIn("data-scene", page)
                self.assertNotIn("PRIVATE_MARKER", page)
                self.assertEqual(set(sources(cfg)), enabled)
            render(cfg, dest)
            self.assertFalse(hardware & {p.name for p in dest.iterdir()})
            self.assertFalse((dest / "telemetry.js").exists())

    def test_extensions_opt_in(self):
        old = sources(load("examples/server.toml"))
        self.assertFalse({"temperature", "swap", "pressure"} & set(old))
        cfg = load("examples/demo.toml")
        cfg["host_seconds"] = 1
        data = demo.sample(cfg)
        self.assertLess(len(json.dumps(data)), 32768)
        for key in ["temperature", "swap", "pressure"]:
            self.assertIn(key, data["sources"])
        self.assertEqual(len(data["sources"]["network"]["value"]["samples"]), 180)

    def test_pressure_uses_only_some_and_rejects_bad_inputs(self):
        with tempfile.TemporaryDirectory() as td:
            for i, name in enumerate(("cpu", "memory", "io")):
                Path(td, name).write_text(
                    f"some avg10={i}.23 avg60=4.52 avg300=0.5 total=42\n"
                    "full avg10=98.00 avg60=0.55 avg300=0.22 total=3\n"
                )
            self.assertEqual(host.pressure(Path(td)), dict(cpu=0.23, memory=1.23, io=2.23))
            for bad in ["full avg10=0.00", "some avg10=100.25", "some avg10=nan", ""]:
                Path(td, "io").write_text(bad)
                with self.assertRaises(ValueError):
                    host.pressure(Path(td))

    def test_swap(self):
        self.assertEqual(
            host.swap("SwapTotal: 10 kB\nSwapFree: 3 kB"), dict(total=10240, used=7168)
        )
        self.assertEqual(host.swap("SwapTotal: 0 kB\nSwapFree: 0 kB"), dict(total=0, used=0))
        with self.assertRaises(ValueError):
            host.swap("SwapTotal: 1 kB\nSwapFree: 2 kB")

    def test_only_identified_package_sensors(self):
        with tempfile.TemporaryDirectory() as td:

            def create(num, driver, sensor, temp):
                root = Path(td, "hwmon" + str(num))
                root.mkdir()
                (root / "name").write_text(driver)
                (root / "temp1_label").write_text(sensor)
                (root / "temp1_input").write_text(str(temp))

            create(1, "nvme", "Package id 0", 66000)
            create(2, "k10temp", "Tctl", 79000)
            with self.assertRaises(ValueError):
                host.temperature(Path(td))
            create(3, "coretemp", "Package id 0", 41000)
            create(4, "k10temp", "Tdie", 48400)
            self.assertEqual(host.temperature(Path(td)), 48.4)
            Path(td, "hwmon4", "temp1_input").write_text("PRIVATE_MARKER")
            self.assertEqual(host.temperature(Path(td)), 41)

    def test_bounded_samples_and_failure_isolation(self):
        cfg = load("examples/demo.toml")
        cfg["widgets"].update(storage=False, apps=False)
        cfg["host_seconds"] = 60
        with (
            tempfile.TemporaryDirectory() as td,
            patch.object(collector, "temperature", side_effect=[40, 41, 42, 43, OSError(), 38]),
            patch.object(collector, "pressure", return_value=dict(cpu=1, memory=2, io=0)),
            patch.object(
                collector.Collector,
                "network",
                side_effect=[
                    None,
                    dict(rx=20, tx=10),
                    dict(rx=0, tx=0),
                    dict(rx=18, tx=8),
                    None,
                    dict(rx=15, tx=5),
                ],
            ),
        ):
            c = collector.Collector(host.settings(cfg), Path(td))
            for _ in range(4):
                c.sample()
            s = c.snapshot()["sources"]
            self.assertEqual(s["temperature"]["value"], dict(celsius=43, samples=[41, 42, 43]))
            self.assertEqual(
                s["network"]["value"], dict(rx=18, tx=8, samples=[[20, 10], [0, 0], [18, 8]])
            )
            self.assertEqual(s["pressure"]["value"], dict(cpu=1, memory=2, io=0))
            c.sample()
            self.assertEqual(c.snapshot()["sources"]["temperature"]["status"], "stale")
            c.sample()
            s = c.snapshot()["sources"]
            self.assertEqual(s["temperature"]["value"]["samples"], [38])
            self.assertEqual(s["network"]["value"]["samples"], [[15, 5]])
