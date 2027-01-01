"""Check the release inputs inside the same filesystem the WSGI app serves."""

import argparse
import os
import shutil
from contextlib import nullcontext
from pathlib import Path

from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import bank_from_catalog, build_bank, iter_catalog

from check_fidelity import read_results
from excerpts import Excerpts, digest
from instruments import PLAYER, physical, playing_replay
from library import Library
from offline import template as offline_player
from portable import template as physical_player

ROOT = Path(__file__).resolve().parent
COMMONS = ROOT / "projects"
PACK = ROOT / "vendor/twins/fretted-neck-assembly/classical-650"
REPORT = ROOT / "docs/fidelity.csv"


def _prepare_release(output: Path, library: Library, bank: dict):
    """Keep the full catalog and just the inputs needed for this instrument's tunings."""
    bank_root = output / "bank"
    bank_root.mkdir()
    for item in bank["complexes"]:
        slug = item["source"]["slug"]
        (bank_root / slug).mkdir()
        for name in ("project.json", "sound.graph.json"):
            shutil.copyfile(COMMONS / slug / name, bank_root / slug / name)
    if canonical_json(build_bank(bank_root, PACK)) != canonical_json(bank):
        raise ValueError("Prepared instrument inputs changed the reference bank.")
    library.save(output, os.environ.get("VIBES_REVISION", ""))


def check_measurement(row, source, graph_hash):
    """Reject stale measurements when preparing a new catalogue, even without media."""
    origin = source["graph"]["meta"]["provenance"]
    analysis = origin["analysis"]
    if (not row or row["graph_sha256"] != graph_hash or row["source_sha256"] != origin["sha256"]
            or int(row["frames"]) != analysis["end_frame"] - analysis["start_frame"]
            or int(row["channels"]) != analysis["channels"]):
        raise ValueError(f"Measurement does not match {source['slug']}.")


def check(prepare_release: Path | None = None):
    if prepare_release is not None and playing_replay() is None:
        raise ValueError("Missing calibration replay for the staged player.")
    for path in (*PLAYER.values(), PACK / "NOTICE.md", PACK.parents[1] / "CERN-OHL-W-2.0.txt",
                 ROOT / "vendor/spec/LICENSE", ROOT / "NOTICE", ROOT / "LICENSE",
                 ROOT / "notices/amarante-OFL.txt", ROOT / "notices/figtree-OFL.txt",
                 ROOT / "web/index.html", ROOT / "web/style.css", ROOT / "web/app.js",
                 ROOT / "web/landing.html", ROOT / "web/landing.css", ROOT / "web/preview.js",
                 ROOT / "web/physical.js", ROOT / "web/physical-worker.mjs", ROOT / "web/physical.css",
                 ROOT / "web/physical-spectrum.js", ROOT / "web/physical-compare.js",
                 ROOT / "web/take-worker.js",
                 ROOT / "web/physical-plots.js", ROOT / "web/physical-nodes.js",
                 ROOT / "web/collection.js", ROOT / "web/collection.css",
                 ROOT / "web/graph-files.js", ROOT / "web/frames.js", ROOT / "web/frames.css",
                 ROOT / "web/listen.js", ROOT / "web/listen-worker.js", ROOT / "web/spectral.js",
                 ROOT / "web/native.js", ROOT / "web/dsp.js", ROOT / "library.py"):
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f"missing release file {path.name}")
    notice = (COMMONS / "LICENSE").read_text().strip()
    offline_player()
    physical_player()
    library = Library()
    scores = read_results(REPORT) if prepare_release is not None else {}
    count = 0
    selected = []
    checked = set()
    directory = os.environ.get("VIBES_EXCERPTS")
    excerpts = Excerpts(Path(directory), COMMONS) if directory else None
    if prepare_release is not None:
        prepare_release.mkdir(exist_ok=True)
        if any(prepare_release.iterdir()):
            raise ValueError("The release directory must be empty.")
    with ((prepare_release / "complexes.rows").open("xb") if prepare_release else nullcontext()) as stream:
        for source in iter_catalog(COMMONS):
            meta = source["graph"].get("meta", {})
            slug = source["slug"]
            if (source["licence"] != "MIT" or meta.get("licence") != "MIT"
                    or not notice or meta.get("notice") != notice):
                raise ValueError(f"{slug} is missing the public MIT grant")
            if excerpts and meta.get("provenance"):
                if slug not in excerpts.items:
                    raise ValueError(f"Missing credited excerpt for {slug}.")
                excerpts.describe(slug, source)
                excerpts.audio(slug)
                checked.add(slug)
            if source["excitation"]["role"] != "probe":
                selected.append(source)
            if stream is not None:
                graph = (COMMONS / slug / "sound.graph.json").read_bytes()
                origin = digest(graph)
                if meta.get("provenance"):
                    check_measurement(scores.pop(slug, None), source, origin)
                library.add(source, stream, graph_digest=origin, graph_bytes=graph if physical(source) else None)
            count += 1
    if scores:
        raise ValueError("Measurements include studies absent from the fitted graphs.")
    if excerpts:
        if checked != excerpts.items.keys():
            raise ValueError("The excerpt pack and graph set disagree.")
        print(f"{len(checked)} verified CC0 excerpts")
    bank = bank_from_catalog(selected, PACK)
    if bank["geometry"]["slug"] != "fretted-neck-assembly" or any(
            len(item["voices"]) != 120 for item in bank["complexes"]):
        raise ValueError("the lab requires all positions on the classical guitar")
    if prepare_release is not None:
        _prepare_release(prepare_release, library, bank)
    print(f"{count} studies, {len(bank['complexes'])} guitar graphs, 120 positions each")


def verify_excerpts(prepared: Path):
    """Require complete, credited comparisons when adding them to a graph release."""
    library = Library.open(prepared, os.environ["VIBES_REVISION"])
    excerpts = Excerpts(Path(os.environ["VIBES_EXCERPTS"]), COMMONS, graph_digests=library.origins)
    excerpts.check(library[slug] for slug in library.spans)
    scores = read_results(REPORT)
    if scores.keys() != excerpts.items.keys() or any(
            scores[s]["excerpt_sha256"] != item["sha256"] for s, item in excerpts.items.items()):
        raise ValueError("Measurement references do not match the approved comparison pack.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--prepare-release", type=Path, help="write release inputs to an empty directory")
    action.add_argument("--verify-excerpts", type=Path, help="check a pack against a prepared release")
    args = parser.parse_args()
    if args.verify_excerpts:
        verify_excerpts(args.verify_excerpts)
    else:
        check(args.prepare_release)
