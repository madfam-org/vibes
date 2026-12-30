"""Bounded serving for a commons of individually addressable native graphs."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from hyperobjects_schemas.generator_output import canonical_json

from instruments import Programs, physical


def index_row(source):
    """Keep the search list small. Details carry the graph and full evidence."""
    meta = source["graph"].get("meta", {})
    summary = {"study": meta["study"]} if "study" in meta else {}
    provenance = meta.get("provenance")
    if isinstance(provenance, dict):
        summary["provenance"] = {key: provenance[key] for key in ("library", "creator", "licence")
                                 if key in provenance}
    return {
        "slug": source["slug"], "name": source["name"], "excitation": source["excitation"],
        "modes": [{"gain": mode["gain"]} for mode in source["modes"]],
        "graph": {"meta": summary},
    }


class Library:
    """One canonical row per complex. Production keeps only the index and offsets in RAM."""

    def __init__(self):
        self.index = []
        self.spans = {}
        self.origins = {}
        self.size = 0
        self.file = None
        self.local = {}
        self.programs = Programs()

    def add(self, source, stream=None, *, graph_digest=None, graph_bytes=None):
        slug = source["slug"]
        if slug in self.spans:
            raise ValueError("Duplicate sound complex.")
        if physical(source):
            if not graph_bytes:
                raise ValueError("A physical study needs the original graph.")
            self.programs.add(source, graph_bytes, Path(stream.name).parent if stream else None)
        data = canonical_json(source)
        if self.spans:
            if stream is not None:
                stream.write(b",")
            self.size += 1
        self.spans[slug] = (self.size, len(data), hashlib.sha256(data).hexdigest())
        self.index.append(index_row(source))
        if stream is not None:
            if not graph_digest:
                raise ValueError("A prepared graph needs its source digest.")
            self.origins[slug] = graph_digest
            stream.write(data)
        else:
            self.local[slug] = data
        self.size += len(data)

    def save(self, directory, revision):
        self.programs.save(directory, revision)
        info = {"revision": revision, "index": self.index, "spans": self.spans,
                "origins": self.origins, "size": self.size}
        (directory / "sources.json").write_bytes(canonical_json(info) + b"\n")

    @classmethod
    def open(cls, directory: Path, revision: str):
        info = json.loads((directory / "sources.json").read_bytes())
        self = cls()
        self.index, self.spans, self.size = info["index"], info["spans"], info["size"]
        self.origins = info["origins"]
        self.file = directory / "complexes.rows"
        if (not self.index or info["revision"] != revision or self.file.is_symlink()
                or self.file.stat().st_size != self.size or len(self.index) != len(self.spans)
                or self.origins.keys() != self.spans.keys()):
            raise ValueError("Expected a catalogue prepared for this release.")
        offset = 0
        for item in self.index:
            slug = item["slug"]
            start, length, digest = self.spans[slug]
            if (start != offset or length < 1 or start+length > self.size
                    or not re.fullmatch("[0-9a-f]{64}", digest)
                    or not re.fullmatch("[0-9a-f]{64}", self.origins[slug])):
                raise ValueError("Unexpected graph span.")
            offset = start+length+1
        if offset != self.size+1:
            raise ValueError("Incomplete graph index.")
        # Check the enclosing catalogue first. Only its validated index can
        # define the instrument set expected for this release.
        self.programs = Programs.open(directory, revision, self.index, self.origins)
        return self

    def __getitem__(self, slug):
        start, length, digest = self.spans[slug]
        if self.file is None:
            return json.loads(self.local[slug])
        # Separate handles keep independent requests from sharing a seek position.
        with self.file.open("rb") as stream:
            stream.seek(start)
            data = stream.read(length)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Unexpected graph digest.")
        source = json.loads(data)
        if source["slug"] != slug:
            raise ValueError("Unexpected graph identity.")
        return source

    def get(self, slug):
        return self[slug] if slug in self.spans else None

    def instruments(self):
        for item in self.index:
            if item["excitation"]["role"] != "probe":
                yield self[item["slug"]]

    def chunks(self):
        if self.file is None:
            for i, row in enumerate(self.local.values()):
                if i:
                    yield b","
                yield row
            return
        with self.file.open("rb") as stream:
            while block := stream.read(256*1024):
                yield block


class FullCatalogue:
    """Stream the existing canonical JSON API, including correct HEAD length."""

    prefix = b'{"complexes":['

    def __init__(self, library, metadata):
        self.library = library
        self.suffix = b"]," + canonical_json(metadata)[1:] + b"\n"
        self.size = len(self.prefix)+library.size+len(self.suffix)

    def __iter__(self):
        yield self.prefix
        yield from self.library.chunks()
        yield self.suffix
