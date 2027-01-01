"""Entrypoint used by the installed systemd service."""

from pathlib import Path
import json
import os
import sys

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
from core.collector import run  # noqa: E402

if __name__ == "__main__":
    run(
        json.loads((HERE / "settings.json").read_bytes()), Path(os.environ["CREDENTIALS_DIRECTORY"])
    )
