"""Replay every graph through the browser DSP without network access or an audio device."""

import argparse
import contextlib
import json
import subprocess
import sys
from pathlib import Path

from hyperobjects_sound import catalog, response

from excerpts import Excerpts
from stage import COMMONS, ROOT


def audit(directory: Path):
    recordings = Excerpts(directory, COMMONS)
    rows = catalog(COMMONS)
    with contextlib.redirect_stdout(sys.stderr):
        recordings.check(rows)
    signals = []
    for row in rows:
        string = row["excitation"]["role"] == "string"
        study = row["graph"]["meta"].get("study") or {
            "family": "instruments", "hz": 220, "tags": ["pluck"] if string else ["tine"]
        }
        result = response(row, study["hz"], 650 if string else None)
        signals.append([row["slug"], result, study])
    subprocess.run(["node", str(ROOT / "audit_audio.cjs"), str(directory)],
                   input=json.dumps(signals).encode(), check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="pack created by capture.py")
    audit(parser.parse_args().directory)
