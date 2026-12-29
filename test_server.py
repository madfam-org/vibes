"""Exercise the WSGI app with the local commons, without a network or audio device."""

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults

from hyperobject_graph import catalogue_from_json
from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import build_bank, catalog, response
from hyperobjects_sound.graph import SOUND_PACK

import server

LAB = Path(__file__).resolve().parent
ROOT = LAB / "projects"
PACK = LAB / "vendor/twins/fretted-neck-assembly/classical-650"


class LabTest(unittest.TestCase):
    def setUp(self):
        self.app = server.create_app(ROOT, PACK)

    def request(self, url, expected=200, method="GET", host="vibes-lab.madfam.io"):
        env = {}
        setup_testing_defaults(env)
        path, _, query = url.partition("?")
        env.update(PATH_INFO=path, QUERY_STRING=query, REQUEST_METHOD=method, HTTP_HOST=host)

        def start(status, headers):
            self.assertEqual(int(status.split()[0]), expected, url)
            self.headers = dict(headers)

        body = b"".join(self.app(env, start))
        self.assertEqual(self.headers["X-Content-Type-Options"], "nosniff")
        self.assertIn("noindex", self.headers["X-Robots-Tag"])
        self.assertIn("no-transform", self.headers["Cache-Control"])
        self.assertIn("default-src 'self'", self.headers["Content-Security-Policy"])
        self.assertEqual(self.headers["Cross-Origin-Resource-Policy"], "same-origin")
        self.assertNotIn("Access-Control-Allow-Origin", self.headers)
        if method != "HEAD":
            self.assertEqual(int(self.headers["Content-Length"]), len(body))
        return body

    def test_landing_and_lab_are_separate_origins(self):
        for host in ("vibes.madfam.io", "VIBES.madfam.io:443", "localhost:8080"):
            home = self.request("/", host=host)
            self.assertEqual(home, self.request("/index.html", host=host))
            self.assertIn(b'https://vibes-lab.madfam.io/', home)
            self.assertNotIn(b'/app.js', home)
            self.request("/landing.css", host=host)
            for path in ("/api/v1/complexes", "/api/v1/bank", "/app.js", "/collection.js",
                         "/preview.js", "/landing.html", "/collection.css"):
                self.request(path, 404, host=host)
        for host in ("vibes-lab.madfam.io", "127.0.0.1:8080"):
            self.assertIn(b'/app.js', self.request("/", host=host))
            self.request("/landing.html", 404, host=host)
            self.request("/api/v1/nodes", host=host)
        self.request("/", 421, host="unexpected.example")
        for path in ("/ready", "/health"):
            self.request(path, host="192.0.2.1:8080")

    def test_release_exposes_revision_and_public_sources(self):
        with patch.dict("os.environ", {"VIBES_REVISION": "a" * 40}):
            self.app = server.create_app(ROOT, PACK)
            self.assertEqual(json.loads(self.request("/health"))["revision"], "a" * 40)
            with patch.object(server, "build_bank", wraps=build_bank) as compile_bank:
                self.request("/ready")
                self.request("/api/v1/complexes")
                self.assertEqual(compile_bank.call_count, 1)
            self.assertIn(b"Disallow: /", self.request("/robots.txt"))
            self.assertIn(b"github.com/madfam-org/vibes", self.request("/"))
            self.request("/favicon.svg")
            self.request("/llms.txt")

    def test_ready_requires_a_valid_pack_but_health_does_not(self):
        self.assertEqual(json.loads(self.request("/ready"))["status"], "ready")
        self.app = server.create_app(ROOT, PACK / "missing")
        self.assertEqual(json.loads(self.request("/health"))["status"], "ok")
        for url in ("/ready", "/api/v1/complexes", "/api/v1/bank"):
            self.assertNotIn(str(PACK).encode(), self.request(url, 503))

    def test_one_target_per_position_independent_of_timbre(self):
        info = json.loads(self.request("/api/v1/complexes"))
        self.assertEqual(info["complexes"], catalog(ROOT))
        self.assertEqual(info["geometry"]["preset"], "classical-650")
        positions = info["targets"]
        self.assertEqual(len(positions), 120)
        self.assertEqual(len({canonical_json(v["target"]) for v in positions}), 120)
        self.assertEqual(set(positions[0]), {"target", "note", "length_mm", "node"})
        self.assertEqual(positions[-1]["target"]["fret"], "fingerboard/fret_19")

    def test_node_catalogue_round_trips_through_the_shared_graph_core(self):
        url = json.loads(self.request("/api/v1/complexes"))["nodes"]
        nodes = json.loads(self.request(url))
        self.assertEqual(nodes["kernel"], "sound")
        self.assertEqual(catalogue_from_json(nodes),
                         (SOUND_PACK.catalogue(), SOUND_PACK.param_kinds()))
        self.request(url + "?file=any", 400)

    def test_free_lab_needs_only_the_sound_commons(self):
        self.app = server.create_app(ROOT)
        self.request("/ready")
        info = json.loads(self.request("/api/v1/complexes"))
        self.assertIsNone(info["geometry"])
        self.assertEqual(info["targets"], [])
        self.assertEqual(info["complexes"], catalog(ROOT))
        point = json.loads(self.request(
            "/api/v1/response?complex=finger-pluck&frequency_hz=220&length_mm=224"))
        self.assertEqual([mode["hz"] for mode in point["modes"]], [220, 660, 1100, 1540, 1980])
        self.request("/api/v1/bank", 503)

    def test_inspect_pluck_and_strike(self):
        sources = {s["slug"]: s for s in catalog(ROOT)}
        for slug, length in (("finger-pluck", 650), ("reed-tine", None)):
            url = f"/api/v1/response?complex={slug}&frequency_hz=220"
            if length:
                url += f"&length_mm={length}"
            self.assertEqual(json.loads(self.request(url)), response(sources[slug], 220, length))

    def test_every_family_can_be_previewed_without_a_twin(self):
        self.app = server.create_app(ROOT)
        sources = json.loads(self.request("/api/v1/complexes"))["complexes"]
        families = set()
        for source in sources:
            if source["excitation"]["role"] != "probe":
                continue
            study = source["graph"]["meta"]["study"]
            families.add(study["family"])
            with self.subTest(slug=source["slug"]):
                actual = self.request(f"/api/v1/response?complex={source['slug']}&frequency_hz={study['hz']}")
                self.assertEqual(json.loads(actual), response(source, study["hz"]))
        self.assertEqual(families, {"instruments", "nature", "voices", "animals"})

    def test_download_matches_cli(self):
        for query, tuning in (("", 440), ("?reference_hz=432.5", 432.5)):
            data = self.request("/api/v1/bank" + query)
            self.assertIn("attachment", self.headers["Content-Disposition"])
            expected = build_bank(ROOT, PACK, reference_hz=tuning)
            self.assertEqual(data, canonical_json(expected) + b"\n")

    def test_bad_queries_return_json(self):
        for url in (
            "bank?reference_hz=399", "bank?reference_hz=481", "bank?reference_hz=nan",
            "bank?reference_hz=440&reference_hz=432", "complexes?path=other",
            "response?complex=missing&frequency_hz=220", "response?complex=reed-tine",
            "response?complex=reed-tine&frequency_hz=220&length_mm=650",
            "response?complex=finger-pluck&frequency_hz=220",
            "response?complex=finger-pluck&frequency_hz=220&length_mm=1",
        ):
            with self.subTest(url=url):
                self.assertTrue(json.loads(self.request("/api/v1/" + url, 400))["error"])
        self.request("/api/v1/bank", 405, "POST")

    def test_static_routes_are_flat(self):
        with TemporaryDirectory() as folder, patch.object(server, "WEB", Path(folder)):
            for name in ("index.html", "app.js", "style.css", "Inter-400.woff2"):
                (server.WEB / name).write_text(name)
                self.assertEqual(self.request("/" + name), name.encode())
            self.assertEqual(self.headers["Content-Type"], "font/woff2")
            self.assertEqual(self.request("/"), b"index.html")
            self.assertEqual(self.request("/", method="HEAD"), b"")
            (server.WEB / "linked.woff2").symlink_to(server.WEB / "index.html")
            for path in ("/linked.woff2", "/../server.py", "/server.py", "/nested/Inter-400.woff2"):
                self.request(path, 404)


if __name__ == "__main__":
    unittest.main()
