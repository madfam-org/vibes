"""Exercise the WSGI app with the local commons, without a network or audio device."""

import base64
import hashlib
import json
import shutil
import unittest
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults

from hyperobject_graph import catalogue_from_json
from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import bank_from_catalog, build_bank, catalog, iter_catalog, response
from hyperobjects_sound.graph import SOUND_PACK

import server
import stage

LAB = Path(__file__).resolve().parent
ROOT = LAB / "projects"
PACK = LAB / "vendor/twins/fretted-neck-assembly/classical-650"


@lru_cache(maxsize=1)
def expected_sources():
    return catalog(ROOT)


def local_edit_cache(test):
    """Exercise the one-entry invalidation policy without evicting the suite's full snapshot."""
    fresh = lru_cache(maxsize=1)(server._local_library.__wrapped__)
    return patch.object(server, "_local_library", fresh)(test)


class LabTest(unittest.TestCase):
    def setUp(self):
        # Exercise the immutable snapshot by default. The local-edit case
        # opts back into development mode and checks both file stamps.
        self.enterContext(patch.dict("os.environ", VIBES_REVISION="b"*40, VIBES_EXCERPTS=""))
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
                         "/preview.js", "/landing.html", "/collection.css", "/frames.css",
                         "/listen.js", "/listen-worker.js", "/spectral.js", "/native.js", "/dsp.js"):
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
            with patch.object(server, "bank_from_catalog", wraps=bank_from_catalog) as compile_bank:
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
        self.assertEqual(info["complexes"], expected_sources())
        self.assertEqual(info["geometry"]["preset"], "classical-650")
        positions = info["targets"]
        self.assertEqual(len(positions), 120)
        self.assertEqual(len({canonical_json(v["target"]) for v in positions}), 120)
        self.assertEqual(set(positions[0]), {"target", "note", "length_mm", "node"})
        self.assertEqual(positions[-1]["target"]["fret"], "fingerboard/fret_19")

    @patch.dict("os.environ", {"VIBES_REVISION": "b" * 40})
    def test_index_and_detail_match_the_original_catalogue(self):
        self.app = server.create_app(ROOT, PACK)
        url = "/api/v1/complexes"
        full = json.loads(self.request(url))
        index = json.loads(self.request(url + "?view=index"))
        rows = full.pop("complexes")
        compact = index.pop("complexes")
        self.assertEqual(full, index)
        self.assertEqual([row["slug"] for row in rows], [row["slug"] for row in compact])
        for row, item in zip(rows, compact):
            self.assertEqual(set(item), {"slug", "name", "excitation", "modes", "graph"})
            self.assertEqual(item["modes"], [{"gain": mode["gain"]} for mode in row["modes"]])
            self.assertEqual(set(item["graph"]), {"meta"})
            meta = item["graph"]["meta"]
            self.assertEqual(meta.get("study"), row["graph"]["meta"].get("study"))
            self.assertLessEqual(meta.keys(), {"study", "provenance"})
            credit = row["graph"]["meta"].get("provenance")
            if credit:
                self.assertEqual(meta["provenance"], {k: credit[k] for k in ("library", "creator", "licence")})
            else:
                self.assertNotIn("provenance", meta)
        for slug in ("warbler-call", "finger-pluck", "fsd-bark-100032", "vsco-piccolo-sustain-g6-9509e21"):
            row = next(s for s in rows if s["slug"] == slug)
            self.assertEqual(json.loads(self.request(url + "?slug=" + slug)), row)
        self.request(url + "?slug=unknown", 404)
        self.request(url + "?slug=../projects", 404)
        for query in ("view=bad", "view=", "slug=", "view=index&slug=warbler-call",
                      "slug=x&slug=y", "view=index&view=index"):
            self.request(url + "?" + query, 400)

    @patch.dict("os.environ", {"VIBES_REVISION": ""})
    @local_edit_cache
    def test_local_edits_invalidate_sources_and_keep_provenance_in_detail(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            study = root / "warbler-call"
            study.mkdir()
            for name in ("project.json", "sound.graph.json"):
                shutil.copyfile(ROOT / study.name / name, study / name)
            self.app = server.create_app(root)
            url = "/api/v1/complexes?slug=warbler-call"
            with patch.object(server, "iter_catalog", wraps=iter_catalog) as read:
                self.request(url)
                self.request("/api/v1/complexes?view=index")
                self.assertEqual(read.call_count, 1)
                graph = study / "sound.graph.json"
                value = json.loads(graph.read_bytes())
                credit = {"library": "Library", "creator": "Source", "licence": "CC0-1.0"}
                proof = {**credit, "source_url": "https://example.org/source"}
                value["meta"]["provenance"] = proof
                graph.write_bytes(canonical_json(value))
                info = json.loads(self.request("/api/v1/complexes?view=index"))
                self.assertEqual(info["complexes"][0]["graph"]["meta"]["provenance"], credit)
                self.assertEqual(json.loads(self.request(url))["graph"]["meta"]["provenance"], proof)
                self.assertEqual(read.call_count, 2)
                (study / "project.json").unlink()
                self.request(url, 503)

    @patch.dict("os.environ", {"VIBES_REVISION": "c" * 40})
    def test_prepared_release_reads_once_and_tunes_only_compatible_graphs(self):
        with TemporaryDirectory() as folder:
            prepared = Path(folder)
            stage.check(prepared)
            bank_root = prepared / "bank"
            self.assertEqual({p.name for p in bank_root.iterdir()}, {"finger-pluck", "bridge-pluck"})
            expected = bank_from_catalog(expected_sources(), PACK, reference_hz=432)
            with (
                patch.object(server, "iter_catalog", side_effect=AssertionError("unexpected reparse")),
                patch.object(server, "build_bank", wraps=build_bank) as compile_bank,
            ):
                self.app = server.create_app(prepared / "no-raw-graphs", PACK, prepared=prepared)
                self.request("/ready")
                self.request("/api/v1/complexes?view=index")
                self.request("/api/v1/bank?reference_hz=440")
                self.request("/api/v1/bank")
                self.assertLess((prepared / "sources.json").stat().st_size, 2_000_000)
                self.assertLess(len(self.request("/api/v1/complexes?view=index")), 1_000_000)
                with patch.object(server.FullCatalogue, "__iter__", side_effect=AssertionError("body")):
                    self.assertFalse(self.request("/api/v1/complexes", method="HEAD"))
                    length = int(self.headers["Content-Length"])
                payload = self.request("/api/v1/complexes")
                self.assertEqual(len(payload), length)
                self.assertEqual(json.loads(payload)["complexes"], expected_sources())
                del payload
                fitted = json.loads(self.request("/api/v1/complexes?slug=fsd-bark-100032"))
                self.assertEqual(fitted["graph"]["nodes"][-1]["type"], "resynthesize")
                fit = json.loads(self.request("/api/v1/fidelity?slug=fsd-bark-100032"))
                self.assertEqual(fit["version"], fitted["version"])
                self.assertEqual(fit["source_sha256"], fitted["graph"]["meta"]["provenance"]["sha256"])
                self.request("/api/v1/complexes?slug=warbler-call")
                data = self.request("/api/v1/bank?reference_hz=432")
                self.assertEqual(data, canonical_json(expected) + b"\n")
                self.assertEqual(compile_bank.call_count, 2)
                self.assertTrue(all(c.args[0] == bank_root for c in compile_bank.call_args_list))
                spans = json.loads((prepared / "sources.json").read_bytes())["spans"]
                with (prepared / "complexes.rows").open("r+b") as file:
                    file.seek(spans["fsd-bark-100032"][0] + 2)
                    file.write(b"X")
                self.request("/api/v1/complexes?slug=fsd-bark-100032", 503)
                self.request("/api/v1/complexes?slug=warbler-call")
            with (
                patch.dict("os.environ", {"VIBES_REVISION": "d" * 40}),
                self.assertRaisesRegex(ValueError, "prepared for this release"),
            ):
                server.create_app(ROOT, PACK, prepared=prepared)
            with (prepared / "complexes.rows").open("ab") as file:
                file.write(b"x")
            with self.assertRaisesRegex(ValueError, "prepared for this release"):
                server.create_app(ROOT, PACK, prepared=prepared)

    def test_node_catalogue_round_trips_through_the_shared_graph_core(self):
        url = json.loads(self.request("/api/v1/complexes?view=index"))["nodes"]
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
        self.assertEqual(info["complexes"], expected_sources())
        point = json.loads(self.request(
            "/api/v1/response?complex=finger-pluck&frequency_hz=220&length_mm=224"))
        self.assertEqual([mode["hz"] for mode in point["modes"]], [220, 660, 1100, 1540, 1980])
        self.request("/api/v1/bank", 503)

    def test_offline_player_is_a_self_contained_lab_download(self):
        path = "/api/v1/player"
        self.request(path, 404, host="vibes.madfam.io")
        self.request(path + "?file=other", 400)
        page = self.request(path)
        self.assertIn("attachment", self.headers["Content-Disposition"])
        self.assertIn(b'default-src \'none\'', page)
        self.assertIn(b'id="documents">[]</script>', page)
        code = page.split(b'<script>', 1)[1].split(b'</script>', 1)[0]
        self.assertIn(b"sha256-" + base64.b64encode(hashlib.sha256(code).digest()), page)
        self.assertIn(b'NativeSound.render', code)
        for term in (b'readPCM', b'fetch(', b'XMLHttpRequest', b'/excerpts', b'new Worker('):
            self.assertNotIn(term, code)
        self.assertNotIn(b'<script src=', page)
        self.assertIn(b'GNU AFFERO GENERAL PUBLIC LICENSE', page)
        self.assertIn(b'SIL OPEN FONT LICENSE', page.upper())
        self.assertLess(len(page), 150_000)

    @local_edit_cache
    def test_fidelity_uses_only_the_exact_measured_graph(self):
        slug = "fsd-bark-100032"
        path = "/api/v1/fidelity?slug=" + slug
        with TemporaryDirectory() as tmp:
            root = Path(tmp) / slug
            root.mkdir()
            for name in ("project.json", "sound.graph.json"):
                shutil.copyfile(ROOT / slug / name, root / name)
            self.app = server.create_app(root)
            result = json.loads(self.request(path))
            self.assertEqual(result["slug"], slug)
            self.assertEqual(result["frames"], 14004)
            self.assertEqual(result["channels"], 1)
            self.assertLess(result["native_spectral_error"], result["modal_spectral_error"])
            self.assertGreaterEqual(result["native_energy_distance_ms"], 0)
            self.assertFalse(self.request(path, method="HEAD"))
            self.request(path, 404, host="vibes.madfam.io")
            self.request("/api/v1/fidelity", 400)
            self.request(path + "&slug=" + slug, 400)
            self.request(path + "&edits=1", 400)
            self.request("/api/v1/fidelity?slug=warbler-call", 404)
            self.request("/api/v1/fidelity?slug=fsd-fire-147252", 404)
            # A differently serialized local graph must not inherit the published score.
            with (root / "sound.graph.json").open("a") as handle:
                handle.write("\n")
            self.request(path, 404)
            self.request("/api/v1/complexes?slug=" + slug)

    def test_inspect_pluck_and_strike(self):
        sources = {s["slug"]: s for s in expected_sources()}
        for slug, length in (("finger-pluck", 650), ("reed-tine", None)):
            url = f"/api/v1/response?complex={slug}&frequency_hz=220"
            if length:
                url += f"&length_mm={length}"
            self.assertEqual(json.loads(self.request(url)), response(sources[slug], 220, length))

    @patch.dict("os.environ", {"VIBES_REVISION": "e" * 40})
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
