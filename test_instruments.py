"""Verify the same-origin performance contract independently of optional media."""

import gzip
import hashlib
import json
import os
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from hyperobjects_sound import read_complex
from hyperobjects_sound.graph import compile_program
from hyperobjects_schemas.generator_output import canonical_json

import instruments
import server
from library import Library

ROOT = Path(__file__).resolve().parent
GUITAR = ROOT / "projects/classical-guitar"
ENDPOINT = "/api/v1/instruments"


def call(app, path=ENDPOINT, query="", host="vibes-lab.madfam.io", encoding="", method="GET"):
    response = {}

    def start(status, headers):
        response.update(dict(headers), status=int(status.split()[0]))

    env = dict(REQUEST_METHOD=method, PATH_INFO=path, QUERY_STRING=query, HTTP_HOST=host,
               HTTP_ACCEPT_ENCODING=encoding)
    return response, b"".join(app(env, start))


class ProgramsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = staticmethod(server.create_app(GUITAR))

    def test_public_pins(self):
        for folder, expected in (("projects", instruments.SOUNDS), ("vendor/spec", instruments.SPEC)):
            if (ROOT / folder / ".git").exists():
                commit = subprocess.check_output(["git", "-C", ROOT / folder, "rev-parse", "HEAD"]).decode().strip()
                self.assertEqual(expected, commit)
        self.assertEqual(set(instruments.rankings().values()), set(range(1, 51)))

    def test_inputs_and_program_identity(self):
        headers, payload = call(self.app)
        self.assertEqual(headers["status"], 200)
        row, = json.loads(payload)["instruments"]
        self.assertEqual(row["rank"], 1)
        self.assertEqual(row["ports"], 120)
        self.assertEqual(row["observations"], 38)
        name = "slug=classical-guitar"
        _, raw = call(self.app, query=name)
        program = compile_program(read_complex(GUITAR / "project.json")["graph"])
        self.assertEqual(raw, canonical_json(program) + b"\n")
        self.assertEqual(hashlib.sha256(raw).hexdigest(), row["sha256"])
        self.assertEqual(row["bytes"], len(raw))
        _, graph = call(self.app, query=name + "&view=graph")
        self.assertEqual(graph, (GUITAR / "sound.graph.json").read_bytes())
        self.assertEqual(hashlib.sha256(graph).hexdigest(), row["source"])
        _, data = call(self.app, query=name + "&view=nodes")
        links = json.loads(data)
        nodes = {n["id"]: n for n in json.loads(graph)["nodes"]}
        self.assertEqual(len(nodes), len(links["nodes"]))
        net = program["instrument"]
        self.assertEqual([nodes[n]["params"]["system"] for n in links["elements"]], net["systems"])
        self.assertEqual(net["ports"][row["start"]]["note"], 52)
        for accept in ("gzip", "br, gzip;q=0.7", "GZIP; q=1.00"):
            h, zipped = call(self.app, query=name, encoding=accept)
            self.assertEqual(h["Content-Encoding"], "gzip")
            self.assertEqual(int(h["Content-Length"]), len(zipped))
            self.assertEqual(gzip.decompress(zipped), raw)
            h2, empty = call(self.app, query=name, encoding=accept, method="HEAD")
            self.assertEqual(h, h2)
            self.assertFalse(empty)
        for accept in ("br", "x-gzip", "gzip;q=0", "gzip;q=0.000, br"):
            h, direct = call(self.app, query=name, encoding=accept)
            self.assertNotIn("Content-Encoding", h)
            self.assertEqual(direct, raw)
            self.assertEqual(h["Vary"], "Accept-Encoding")

    def test_only_public_names_and_origins(self):
        for url in (ENDPOINT, *instruments.PLAYER):
            self.assertEqual(call(self.app, url, host="vibes.madfam.io")[0]["status"], 404)
            h, body = call(self.app, url)
            self.assertEqual(h["status"], 200)
            if url in instruments.PLAYER:
                self.assertIn("javascript", h["Content-Type"])
                self.assertEqual(body, instruments.PLAYER[url].read_bytes())
        for path in ("/instruments/player/probe.mjs", "/instruments/player/../design/catalogue.py"):
            self.assertEqual(call(self.app, path)[0]["status"], 404)
        for query in ("view=program", "slug=", "slug=a&slug=b", "slug=x&view=other", "slug=a&path=b"):
            self.assertEqual(call(self.app, query=query)[0]["status"], 400)
        for query in ("slug=../foo", "slug=finger-pluck", "slug=unknown"):
            self.assertEqual(call(self.app, query=query)[0]["status"], 404)

    def test_stage_does_not_require_original_graphs(self):
        with TemporaryDirectory() as td, patch.dict(os.environ, VIBES_REVISION="e"*40, VIBES_EXCERPTS=""):
            directory = Path(td)
            lib = Library()
            graph = (GUITAR / "sound.graph.json").read_bytes()
            with (directory / "complexes.rows").open("xb") as stream:
                lib.add(read_complex(GUITAR / "project.json"), stream,
                        graph_digest=hashlib.sha256(graph).hexdigest(), graph_bytes=graph)
            lib.save(directory, os.environ["VIBES_REVISION"])
            with self.assertRaisesRegex(ValueError, "prepared for this release"):
                Library.open(directory, "d"*40)
            manifest = directory / "instruments.json"
            saved = manifest.read_bytes()
            manifest.write_text(json.dumps({**json.loads(saved), "build": "d"*40}))
            with self.assertRaisesRegex(ValueError, "Instrument index mismatch"):
                Library.open(directory, os.environ["VIBES_REVISION"])
            manifest.write_bytes(saved)
            prepared = server.create_app(directory / "absent", prepared=directory)
            for query in ("", "slug=classical-guitar", "slug=classical-guitar&view=nodes"):
                self.assertEqual(call(prepared, query=query), call(self.app, query=query))
            (directory / "instruments/classical-guitar.program.json.gz").write_bytes(b"damaged")
            self.assertEqual(call(prepared, query="slug=classical-guitar")[0]["status"], 503)


if __name__ == "__main__":
    unittest.main()
