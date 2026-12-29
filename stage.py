"""Check the release inputs inside the same filesystem the WSGI app serves."""

import argparse
import os
import shutil
from pathlib import Path

from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import build_bank, catalog

from excerpts import Excerpts

ROOT = Path(__file__).resolve().parent
COMMONS = ROOT / "projects"
PACK = ROOT / "vendor/twins/fretted-neck-assembly/classical-650"


def _prepare_release(output: Path, sources: list[dict], bank: dict):
    """Keep the full catalog and just the inputs needed for this instrument's tunings."""
    output.mkdir(exist_ok=True)
    if any(output.iterdir()):
        raise ValueError("The release directory must be empty.")
    bank_root = output / "bank"
    bank_root.mkdir()
    for item in bank["complexes"]:
        slug = item["source"]["slug"]
        (bank_root / slug).mkdir()
        for name in ("project.json", "sound.graph.json"):
            shutil.copyfile(COMMONS / slug / name, bank_root / slug / name)
    if canonical_json(build_bank(bank_root, PACK)) != canonical_json(bank):
        raise ValueError("Prepared instrument inputs changed the reference bank.")
    snapshot = {"revision": os.environ.get("VIBES_REVISION", ""), "sources": sources}
    (output / "sources.json").write_bytes(canonical_json(snapshot) + b"\n")


def check(prepare_release: Path | None = None):
    for path in (PACK / "NOTICE.md", PACK.parents[1] / "CERN-OHL-W-2.0.txt",
                 ROOT / "vendor/spec/LICENSE", ROOT / "NOTICE", ROOT / "LICENSE",
                 ROOT / "notices/amarante-OFL.txt", ROOT / "notices/figtree-OFL.txt",
                 ROOT / "web/index.html", ROOT / "web/style.css", ROOT / "web/app.js",
                 ROOT / "web/landing.html", ROOT / "web/landing.css", ROOT / "web/preview.js",
                 ROOT / "web/collection.js", ROOT / "web/collection.css",
                 ROOT / "web/listen.js", ROOT / "web/listen-worker.js", ROOT / "web/spectral.js"):
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f"missing release file {path.name}")
    notice = (COMMONS / "LICENSE").read_text().strip()
    sources = catalog(COMMONS)
    if os.environ.get("VIBES_EXCERPTS"):
        Excerpts(Path(os.environ["VIBES_EXCERPTS"]), COMMONS).check(sources)
    for source in sources:
        meta = source["graph"].get("meta", {})
        if (source["licence"] != "MIT" or meta.get("licence") != "MIT"
                or not notice or meta.get("notice") != notice):
            raise ValueError(f"{source['slug']} is missing the public MIT grant")
    bank = build_bank(COMMONS, PACK)
    if bank["geometry"]["slug"] != "fretted-neck-assembly" or any(
            len(item["voices"]) != 120 for item in bank["complexes"]):
        raise ValueError("the lab requires all positions on the classical guitar")
    if prepare_release is not None:
        _prepare_release(prepare_release, sources, bank)
    print(f"{len(sources)} studies, {len(bank['complexes'])} guitar graphs, 120 positions each")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare-release", type=Path, help="write release inputs to an empty directory")
    check(parser.parse_args().prepare_release)
