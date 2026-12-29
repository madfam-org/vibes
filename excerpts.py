"""Read only the individually credited excerpts bound to this graph revision."""

import hashlib
import json
from pathlib import Path

LOCK = Path(__file__).with_name("excerpts.sha256")
PREFIX = "/api/v1/excerpts"


def digest(data):
    return hashlib.sha256(data).hexdigest()


class Excerpts:
    def __init__(self, directory: Path, commons: Path):
        self.directory = directory
        self.commons = commons
        payload = (directory / "index.json").read_bytes()
        if digest(payload) != LOCK.read_text().strip():
            raise ValueError("Unexpected excerpt pack.")
        self.items = json.loads(payload)
        self.by_id = {item["sha256"]: slug for slug, item in self.items.items()}
        if not self.items or len(self.by_id) != len(self.items):
            raise ValueError("Incomplete or duplicate excerpts.")
        for slug, item in self.items.items():
            self._check_graph(slug, item)
            self._path(item)

    def _check_graph(self, slug, item):
        if digest((self.commons / slug / "sound.graph.json").read_bytes()) != item["graph_sha256"]:
            raise ValueError("The excerpt belongs to another graph revision.")

    def _path(self, item):
        path = self.directory / (item["sha256"] + ".wav")
        if path.is_symlink() or not path.is_file() or path.stat().st_size != item["bytes"]:
            raise ValueError("Missing or incomplete recording.")
        return path

    def describe(self, slug, source):
        item = self.items[slug]
        self._check_graph(slug, item)
        p = source["graph"]["meta"]["provenance"]
        if p["licence"] != "CC0-1.0" or p["sha256"] != item["source_sha256"]:
            raise ValueError("Unexpected recording credit.")
        return {
            "slug": slug, "provenance": p, **item, "wav": f"{PREFIX}/{item['sha256']}.wav",
            "changes": "Selected original PCM frames, replaced container tags with credits.",
        }

    def audio(self, slug):
        item = self.items[slug]
        self._check_graph(slug, item)
        body = self._path(item).read_bytes()
        if digest(body) != item["sha256"]:
            raise ValueError("Recording digest mismatch.")
        return body

    def check(self, sources):
        """Build-time coverage and integrity check, outside the WSGI process."""
        rows = {row["slug"]: row for row in sources if row["graph"]["meta"].get("provenance")}
        if rows.keys() != self.items.keys():
            raise ValueError("Every recording-based graph must have one credited excerpt.")
        for slug, row in rows.items():
            self.describe(slug, row)
            self.audio(slug)
        print(f"{len(rows)} verified CC0 excerpts")
