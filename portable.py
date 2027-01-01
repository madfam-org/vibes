"""Save a full, self-contained vibration lab with one or more physical models."""

from __future__ import annotations

import argparse
import base64
import hashlib
import html
import re
from functools import lru_cache
from pathlib import Path

from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import read_complex

from instruments import PLAYER, PLAYING, VIEWS, Programs, physical, rankings
from offline import ROOT, WEB, b64, font_notices
from projects.docs.instruments.design.catalogue import SOLVERS


def _hash(text):
    return b64(hashlib.sha256(text.encode()).digest())


def _json(value):
    # Programs.save writes canonical numbers. A fresh pack must embed the
    # same bytes for integral observations (including a zero median change).
    return canonical_json(value).decode("utf-8").replace("<", "\\u003c")


def _between(text, left, right):
    if text.count(left) != 1 or text.count(right) != 1:
        raise ValueError("Missing shared lab markup.")
    return text.split(left)[1].split(right)[0].strip()


def bundle():
    """Local files have opaque origins. Inline the pinned, acyclic named imports
    so neither the main thread nor the classic worker needs a module server.
    Only module boundaries are rewritten. Never compile data from an instrument.
    """
    imports = re.compile(
        r"""^import\s+(\{[\w,\s]+\})\s+from ['"](?:\./|\.\./player/|/instruments/(?:player|playing)/)(\w+)\.mjs['"];""", re.MULTILINE)
    exports = re.compile(r"^export ((?:const|function|class) (\w+))", re.MULTILINE)
    resolved = {}

    def dependency(match):
        names, module = match.groups()
        if not set(re.findall(r"\w+", names)).issubset(resolved.get(module, ())):
            raise ValueError(f"Unexpected import from {module}.")
        return f"const {names} = ${module};"

    def link(path):
        code = imports.sub(dependency, path.read_text())
        names = [m[1] for m in exports.findall(code)]
        code = exports.sub(r"\1", code)
        if re.search(r"^\s*(?:import|export)\b|import\s*[(.]", code, re.MULTILINE):
            raise ValueError(f"Unsupported module syntax in {path.name}.")
        return code, names

    source = ["function synthesis() {", "'use strict';"]
    for module in ("math", "noise", "response", "strings", "sources", "phrasing", "perform", "audio", "motion", *PLAYING):
        folder = "playing" if module in PLAYING else "player"
        code, names = link(PLAYER[f"/instruments/{folder}/{module}.mjs"])
        resolved[module] = names
        source.extend([f"const ${module} = (() => {{", code, "return {"+",".join(names)+"};", "})();"])
    worker, names = link(WEB / "physical-worker.mjs")
    if names or len(resolved) != len(PLAYER):
        raise ValueError("Unexpected player modules.")
    source.extend(["return {api:{...$perform,...$motion,...$stroke,prepare:$gesture.prepareGesture,",
                   "frequency:$phrasing.frequency}, listen() {", worker, "}};", "}"])
    return "\n".join(source)


def comparison_worker():
    """Inline only the fixed worker and transform code. User recordings stay data."""
    source = (WEB / "take-worker.js").read_text()
    dependency = "importScripts('/dsp.js','/physical-spectrum.js');"
    if source.count(dependency) != 1:
        raise ValueError("Unexpected take worker dependency.")
    support = "\n".join((WEB / name).read_text() for name in ("dsp.js", "physical-spectrum.js"))
    body = source.replace(dependency, support)
    return "function compareRecording() {\n"+body+"\n}"


@lru_cache(maxsize=1)
def template():
    """Reuse the live controls, solver, WAV metadata, node graph and plots."""
    lab = (WEB / "index.html").read_text()
    study = _between(lab, "<!-- Instrument study -->", "<!-- End instrument study -->")
    logo = _between(lab, '<header><div class="wrap">', '<a href="https://madfam.io">MADFAM</a>')
    styles = "\n".join((WEB / name).read_text() for name in (
        "style.css", "collection.css", "physical.css", "portable.css",
    ))
    for font in WEB.glob("*.woff2"):
        styles = styles.replace(f"url(/{font.name})", f"url(data:font/woff2;base64,{b64(font.read_bytes())})")
    script = bundle()+"\n"+comparison_worker()+"\n"+"\n".join((WEB / name).read_text() for name in (
        "dsp.js", "lab-core.js", "graph-files.js", "physical-spectrum.js", "physical-plots.js",
        "physical-nodes.js", "physical-compare.js", "physical.js", "portable.js",
    ))
    if "</script" in script.lower() or "</style" in styles.lower() or "url(/" in styles:
        raise ValueError("Unexpected embedded resource.")
    notices = [(ROOT / name).read_text() for name in ("NOTICE", "LICENSE", "projects/LICENSE", "projects/NOTICE.md")]
    notices.append(font_notices())
    page = (WEB / "portable.html").read_text()
    parts = {
        "logo": logo, "study": study, "script": script, "code": _hash(script), "styles": styles,
        "sheet": _hash(styles), "licences": html.escape("\n\n".join(notices), quote=False),
    }
    for key, part in parts.items():
        page = page.replace(f"@@{key}@@", part)
    if re.findall(r"@@(\w+)@@", page) != ["catalogue", "packs"] or page.count('id="point">{}</script>') != 1:
        raise ValueError("Incomplete physical player template.")
    return page.encode()


class Download:
    """Stream base64 one object at a time. No full-catalogue buffer per visitor."""

    end = b"</script>\n"

    def __init__(self, programs, slugs):
        if not slugs or len(set(slugs)) != len(slugs):
            raise ValueError("Choose one or more distinct instruments.")
        self.programs = programs
        self.packs = []
        index = programs.index()
        index["instruments"] = []
        checks = index["checks"] = {}
        size = 0
        for slug in slugs:
            if not re.fullmatch(r"[a-z0-9-]+", slug) or slug not in programs.rows:
                raise ValueError("Unknown physical instrument.")
            index["instruments"].append(programs.rows[slug])
            for view in VIEWS:
                key = f"{slug}.{view}.json.gz"
                checks[key] = programs.checks[key]
                start = f'<script type="application/octet-stream" id="{key}">'.encode()
                length = programs.compressed_size(slug, view)
                self.packs.append((start, slug, view, length))
                size += len(start)+4*((length+2)//3)+len(self.end)
        prefix, suffix = template().split(b"@@packs@@\n")
        # Insert escaped data last so titles cannot expand template slots.
        self.prefix = prefix.replace(b"@@catalogue@@", _json(index).encode())
        self.suffix = suffix
        self.size = len(self.prefix)+size+len(suffix)

    def __iter__(self):
        yield self.prefix
        for start, slug, view, length in self.packs:
            data = self.programs.read(slug, view, True)
            if len(data) != length:
                raise ValueError("An instrument changed during the download.")
            yield start
            yield base64.b64encode(data)
            yield self.end
        yield self.suffix


def player(programs, slugs):
    """Check the entire single-model response before sending its HTTP headers."""
    return b"".join(Download(programs, slugs))


def build(slugs):
    programs = Programs()
    for slug in slugs:
        if slug not in SOLVERS:
            raise ValueError(f"Unknown instrument {slug}. Choose a slug from the physical collection.")
        folder = ROOT / "projects" / slug
        item = read_complex(folder / "project.json")
        if item["slug"] != slug or not physical(item):
            raise ValueError("Mismatched instrument.")
        programs.add(item, (folder / "sound.graph.json").read_bytes())
    return player(programs, slugs)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("instruments", nargs="*", help="physical instrument slugs in display order")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--top-50", action="store_true", help="include the 50 ranked instruments")
    group.add_argument("--all", action="store_true", help="include all models, including companion instruments")
    parser.add_argument("--out", required=True, type=Path, help="new HTML file")
    args = parser.parse_args()
    selected = args.instruments
    if args.top_50 or args.all:
        if selected:
            parser.error("Choose a collection or explicit instruments.")
        ranks = rankings()
        selected = sorted(ranks, key=ranks.get)
        if args.all:
            selected.extend(sorted(SOLVERS.keys()-ranks.keys()))
    try:
        data = build(selected)
        with args.out.open("xb") as stream:
            stream.write(data)
    except (OSError, ValueError) as error:
        parser.error(str(error))
