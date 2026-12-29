"""Check the release inputs inside the same filesystem the WSGI app serves."""

from pathlib import Path

from hyperobjects_sound import build_bank, catalog

ROOT = Path(__file__).resolve().parent
COMMONS = ROOT / "projects"
PACK = ROOT / "vendor/twins/fretted-neck-assembly/classical-650"


def check():
    for path in (PACK / "NOTICE.md", PACK.parents[1] / "CERN-OHL-W-2.0.txt",
                 ROOT / "vendor/spec/LICENSE", ROOT / "NOTICE", ROOT / "LICENSE",
                 ROOT / "notices/amarante-OFL.txt", ROOT / "notices/figtree-OFL.txt",
                 ROOT / "web/index.html", ROOT / "web/style.css", ROOT / "web/app.js",
                 ROOT / "web/landing.html", ROOT / "web/landing.css", ROOT / "web/preview.js",
                 ROOT / "web/collection.js", ROOT / "web/collection.css"):
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f"missing release file {path.name}")
    notice = (COMMONS / "LICENSE").read_text().strip()
    sources = catalog(COMMONS)
    for source in sources:
        meta = source["graph"].get("meta", {})
        if (source["licence"] != "MIT" or meta.get("licence") != "MIT"
                or not notice or meta.get("notice") != notice):
            raise ValueError(f"{source['slug']} is missing the public MIT grant")
    bank = build_bank(COMMONS, PACK)
    if bank["geometry"]["slug"] != "fretted-neck-assembly" or any(
            len(item["voices"]) != 120 for item in bank["complexes"]):
        raise ValueError("the lab requires all positions on the classical guitar")
    print(f"{len(sources)} studies, {len(bank['complexes'])} guitar graphs, 120 positions each")


if __name__ == "__main__":
    check()
