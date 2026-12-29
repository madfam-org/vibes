"""Offline pack and HTTP contract tests using generated PCM only."""

import csv
import io
import json
import os
import struct
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults

import capture
import excerpts
import server
import stage
from check_fidelity import HIGHER, LOWER
from projects.docs.importer import sources


def fixture(channels=1, width=2):
    raw = io.BytesIO()
    with wave.open(raw, "wb") as stream:
        stream.setparams((channels, width, 44100, 0, "NONE", "not compressed"))
        stream.writeframes(bytes(range(12 * channels * width)))
    credit = {
        "creator": "Test", "licence": "CC0-1.0", "licence_url": sources.CC0,
        "member": "test.wav", "url": "https://example.org/test", "library": "Fixture",
        "sha256": excerpts.digest(raw.getvalue()),
        "analysis": {"method": "modal-sketch-v1", "rate_hz": 44100, "channels": channels,
                     "source_frames": 12, "start_frame": 2, "end_frame": 9},
    }
    return raw.getvalue(), credit


class CaptureTest(unittest.TestCase):
    def test_window_bit_depth_channels_and_embedded_credits(self):
        for channels, size in [(1, 2), (2, 2), (2, 3)]:
            raw, credit = fixture(channels, size)
            if channels == 1:
                credit["dataset"] = {"title": "Test data", "creator": "Annotator",
                                     "source": "https://example.org/data", "licence": "CC-BY-4.0",
                                     "licence_url": sources.CCBY}
            else:
                credit["credits"] = "Test editor"
            wav, item = capture.excerpt(raw, credit)
            self.assertEqual(len(wav) - 8, struct.unpack_from("<I", wav, 4)[0])
            self.assertEqual(excerpts.digest(wav), item["sha256"])
            self.assertEqual(item["bits"], size * 8)
            with wave.open(io.BytesIO(wav)) as recording:
                self.assertEqual(recording.getparams()[:4], (channels, size, 44100, 7))
                pcm = recording.readframes(7)
                self.assertEqual(pcm, raw[44 + 2 * channels * size:44 + 9 * channels * size])
                self.assertEqual(excerpts.digest(pcm), item["pcm_sha256"])
            self.assertIn(b"CC0-1.0", wav)
            self.assertIn(b"Annotator" if channels == 1 else b"Test editor", wav)
            if channels == 1:
                self.assertIn(sources.CCBY.encode(), wav)

    def test_wrong_rights_wrong_time_and_truncated_audio(self):
        raw, credit = fixture()
        for changes in [{"licence": "CC-BY-4.0"}, *[
            {"analysis": dict(credit["analysis"], **invalid)}
            for invalid in [{"start_frame": -1}, {"end_frame": 13}, {"rate_hz": 48000},
                            {"source_frames": 13}, {"channels": 2}, {"end_frame": 2}]
        ]]:
            with self.assertRaises(ValueError):
                capture.excerpt(raw, dict(credit, **changes))
        with self.assertRaises(ValueError):
            capture.excerpt(raw[:-10], credit)

    def test_reusable_comparisons_check_samples_frames_format_and_attribution(self):
        raw, credit = fixture(2, 3)
        wav, item = capture.excerpt(raw, credit)
        capture._check_clip(wav, item, credit)
        for key, value in (("pcm_sha256", "0"*64), ("source_sha256", "0"*64), ("bits", 16),
                           ("start_frame", 3), ("end_frame", 8), ("channels", 1), ("rate_hz", 48000)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                capture._check_clip(wav, {**item, key: value}, credit)
        with self.assertRaises(ValueError):
            capture._check_clip(wav, item, dict(credit, creator="A different creator"))
        with self.assertRaises(ValueError):
            capture._check_clip(wav, item, dict(credit, licence="CC-BY-4.0"))
        with self.assertRaises(ValueError):
            capture._check_clip(wav[:48] + b"\x00" + wav[49:], item, credit)

    def test_only_graph_binding_can_change_in_a_reused_pack(self):
        raw, credit = fixture()
        wav, item = capture.excerpt(raw, credit)
        old = {"fixture": {**item, "graph_sha256": "a"*64}}
        rows = {"fixture": {"graph_sha256": "b"*64}}
        updated = {"fixture": {**item, **rows["fixture"]}}
        payload = (json.dumps(updated, sort_keys=True, separators=(",", ":"))+"\n").encode()
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            previous, output = root / "old", root / "new"
            previous.mkdir()
            output.mkdir()
            lock = root / "excerpts.sha256"
            lock.write_text(sources.sha(payload)+"\n")
            index = previous / "index.json"
            original = previous / (item["sha256"] + ".wav")
            with patch.object(capture, "LOCK", lock), patch.object(capture, "_credit", return_value=credit):
                index.write_text("{}")
                with self.assertRaisesRegex(ValueError, "set changed"):
                    capture._reuse(previous, output, rows)
                index.write_text(json.dumps({"fixture": {**item, "start_frame": 0}}))
                with self.assertRaisesRegex(ValueError, "pack digest"):
                    capture._reuse(previous, output, rows)
                index.write_text(json.dumps(old))
                original.write_bytes(wav[:-1])
                with self.assertRaisesRegex(ValueError, "truncated"):
                    capture._reuse(previous, output, rows)
                self.assertFalse(list(output.iterdir()))
                original.write_bytes(wav)
                capture._reuse(previous, output, rows)
            self.assertEqual((output / "index.json").read_bytes(), payload)
            self.assertEqual((output / original.name).read_bytes(), wav)
            self.assertEqual(json.loads(index.read_bytes()), old)

    def test_source_lock(self):
        rows = sources.read_lock()
        self.assertEqual(len(rows), 1127)
        for slug, row in rows.items():
            graph = (sources.ROOT / slug / "sound.graph.json").read_bytes()
            self.assertEqual(sources.sha(graph), row["graph_sha256"])
            p = json.loads(graph)["meta"]["provenance"]
            self.assertEqual(sources.provenance(row, p["analysis"]), p)


class ExcerptApiTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.files = self.root / "audio"
        self.files.mkdir()
        raw, self.credit = fixture()
        self.wav, self.item = capture.excerpt(raw, self.credit)
        self.path = self.files / (self.item["sha256"] + ".wav")
        self.path.write_bytes(self.wav)
        self.graph = self.root / "tone/sound.graph.json"
        self.graph.parent.mkdir()
        self.row = {"slug": "tone", "name": {"en": "Tone"}, "excitation": {"role": "probe"},
                    "modes": [{"gain": 1}], "graph": {"meta": {"provenance": self.credit}}}
        self.graph.write_text(json.dumps(self.row["graph"]))
        self.item["graph_sha256"] = excerpts.digest(self.graph.read_bytes())
        manifest = json.dumps({"tone": self.item}).encode()
        (self.files / "index.json").write_bytes(manifest)
        lock = self.root / "pack.sha256"
        lock.write_text(excerpts.digest(manifest))
        self.enterContext(patch.object(excerpts, "LOCK", lock))
        self.enterContext(patch.dict(os.environ, VIBES_EXCERPTS=str(self.files), VIBES_REVISION="a"*40))
        self.enterContext(patch.object(server, "iter_catalog", return_value=[self.row]))
        self.app = server.create_app(self.root)

    def request(self, path, code=200, method="GET", host="127.0.0.1"):
        env = {}
        setup_testing_defaults(env)
        path, _, args = path.partition("?")
        env.update(PATH_INFO=path, QUERY_STRING=args, REQUEST_METHOD=method, HTTP_HOST=host)

        def start(status, headers):
            self.assertEqual(int(status[:3]), code)
            self.headers = dict(headers)
        return b"".join(self.app(env, start))

    def test_only_reviewed_ids_on_lab_with_separate_credit(self):
        descriptor = excerpts.PREFIX + "?slug=tone"
        result = json.loads(self.request(descriptor))
        self.assertEqual(result["provenance"], self.credit)
        path = result["wav"]
        self.assertEqual(self.request(path), self.wav)
        self.assertIn(descriptor, self.headers["Link"])
        self.assertEqual(self.headers["Content-Type"], "audio/wav")
        self.assertIn("immutable", self.headers["Cache-Control"])
        self.assertEqual(self.request(path, method="HEAD"), b"")
        self.assertEqual(self.headers["Content-Length"], str(len(self.wav)))
        for endpoint in (descriptor, path):
            self.request(endpoint, 404, host="vibes.madfam.io")
            self.request(endpoint, 421, host="unknown.example")
            self.request(endpoint, 405, method="POST")
        self.request(descriptor + "&slug=test", 400)
        self.request(path + "?path=x", 400)
        self.request(excerpts.PREFIX + "?slug=finger-pluck", 404)
        self.request(excerpts.PREFIX + "/../server.py", 404)
        self.request(excerpts.PREFIX + "/" + "0"*64 + ".wav", 404)
        with patch.dict(os.environ, VIBES_EXCERPTS=""):
            self.app = server.create_app(self.root)
            self.request(descriptor, 404)
            self.request(path, 404)

    def test_prepared_release_with_optional_pack_and_no_raw_graphs(self):
        prepared = self.root / "release"
        prepared.mkdir()
        library = server.Library()
        with (prepared / "complexes.rows").open("xb") as stream:
            library.add(self.row, stream, graph_digest=self.item["graph_sha256"])
        library.save(prepared, os.environ["VIBES_REVISION"])
        self.graph.unlink()
        # Match this synthetic pack with its own report, independent of the public catalogue.
        report = self.root / "fidelity.csv"
        self.enterContext(patch.object(stage, "REPORT", report))
        score = {"slug": "tone", "frames": 7, "channels": 1,
                 "source_sha256": self.credit["sha256"], "graph_sha256": self.item["graph_sha256"],
                 "excerpt_sha256": self.item["sha256"]}
        for kind in ("modal_", "native_"):
            score.update({kind + key: 0 for key in LOWER})
            score.update({kind + key: 1 for key in HIGHER})

        def write_report(row):
            with report.open("w", newline="", encoding="utf-8") as stream:
                writer = csv.DictWriter(stream, fieldnames=score)
                writer.writeheader()
                writer.writerow(row)

        for change in ({"slug": "other"}, {"excerpt_sha256": "0" * 64}):
            with self.subTest(change=change):
                write_report({**score, **change})
                with self.assertRaisesRegex(ValueError, "Measurement references"):
                    stage.verify_excerpts(prepared)
        write_report(score)
        stage.verify_excerpts(prepared)
        self.app = server.create_app(self.root, prepared=prepared)
        self.assertEqual(self.request(excerpts.PREFIX + "/" + self.item["sha256"] + ".wav"), self.wav)
        library.origins["tone"] = "0" * 64
        library.save(prepared, os.environ["VIBES_REVISION"])
        with self.assertRaisesRegex(ValueError, "graph revision"):
            stage.verify_excerpts(prepared)
        with self.assertLogs(level="WARNING"):
            self.app = server.create_app(self.root, prepared=prepared)
        self.request(excerpts.PREFIX + "?slug=tone", 404)
        self.assertEqual(json.loads(self.request("/api/v1/complexes?slug=tone")), self.row)

    def test_reject_mixed_releases_and_corruption(self):
        pack = excerpts.Excerpts(self.files, self.root)
        pack.check([self.row])
        with self.assertRaises(ValueError):
            pack.check([])
        self.path.write_bytes(self.wav[:-1] + b"x")
        self.request(excerpts.PREFIX + "/" + self.item["sha256"] + ".wav", 503)
        self.graph.write_text("{}")
        self.request(excerpts.PREFIX + "?slug=tone", 503)
        with self.assertRaisesRegex(ValueError, "graph revision"):
            excerpts.Excerpts(self.files, self.root)
        with self.assertLogs(level="WARNING"):
            self.app = server.create_app(self.root)
        self.request(excerpts.PREFIX + "?slug=tone", 404)
        self.request(excerpts.PREFIX + "/" + self.item["sha256"] + ".wav", 404)
        self.assertEqual(json.loads(self.request("/api/v1/complexes?slug=tone")), self.row)
        (self.files / "index.json").write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "Unexpected excerpt pack"):
            excerpts.Excerpts(self.files, self.root)
        with self.assertLogs(level="WARNING"):
            self.app = server.create_app(self.root)
        self.request(excerpts.PREFIX + "?slug=tone", 404)
        self.assertEqual(json.loads(self.request("/api/v1/complexes?slug=tone")), self.row)
