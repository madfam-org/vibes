"""Keep published measurements tied to the graphs without downloading any audio."""

import json
import tempfile
import unittest
from pathlib import Path

from check_fidelity import read_results, review
from projects.docs.importer import sources
from stage import check_measurement

REPORT = Path(__file__).parent / "docs/fidelity.csv"


class FidelityTest(unittest.TestCase):
    def test_every_recording_based_graph_has_one_result(self):
        results = read_results(REPORT)
        lock = sources.read_lock()
        self.assertEqual(results.keys(), lock.keys())
        for slug, row in results.items():
            with self.subTest(slug=slug):
                study = lock[slug]
                self.assertEqual(study["graph_sha256"], row["graph_sha256"])
                self.assertEqual(study["provenance"]["sha256"], row["source_sha256"])
                self.assertEqual(study["family"], row["family"])
                self.assertRegex(row["excerpt_sha256"], r"^[a-f0-9]{64}$")
                graph = json.loads((sources.ROOT / slug / "sound.graph.json").read_bytes())
                nodes = {n["id"]: n for n in graph["nodes"]}
                voice = nodes[graph["outputs"]["voice"]]
                motion = nodes[voice["inputs"]["motion"]]["params"]
                interval = graph["meta"]["provenance"]["analysis"]
                self.assertEqual(interval["end_frame"] - interval["start_frame"], int(row["frames"]))
                self.assertEqual(motion["samples"], int(row["frames"]))
                self.assertEqual(motion["channels"], int(row["channels"]))
                reference = []
                for prefix in ("modal_", "native_"):
                    for metric in ("energy_distance_ms", "first_tenth_error_ms"):
                        self.assertTrue(0 <= row[prefix+metric] <= motion["samples"]/44.1)
                    high = row[prefix+"high_band_db"]
                    self.assertTrue(-80 <= high <= 0)
                    reference.append(high - row[prefix+"high_band_delta_db"])
                self.assertAlmostEqual(*reference)
                self.assertTrue(0 <= row["reference_mean_ratio"] <= 1)
                for prefix in ("modal_", "native_"):
                    self.assertTrue(0 <= row[prefix+"centered_spectral_error"] <= 2)
                self.assertLess(row["native_spectral_error"], row["modal_spectral_error"])
                self.assertLess(row["native_weighted_band_error_db"], row["modal_weighted_band_error_db"])

    def test_preparation_rejects_stale_graph_or_interval_without_accessing_audio(self):
        slug = "fsd-bark-100032"
        values = read_results(REPORT)[slug]
        source = {"slug": slug, "graph": json.loads((sources.ROOT / slug / "sound.graph.json").read_bytes())}
        check_measurement(values, source, values["graph_sha256"])
        for invalid in (None, {**values, "frames": "200"}, {**values, "channels": "2"},
                        {**values, "source_sha256": "1"*64}, {**values, "graph_sha256": "2"*64}):
            with self.assertRaisesRegex(ValueError, "Measurement does not match"):
                check_measurement(invalid, source, values["graph_sha256"])

    def test_selection_checks_each_metric_and_each_study(self):
        reference = read_results(REPORT)
        slug, first = next((s, r) for s, r in reference.items() if r["channels"] == "2")
        before = {slug: first}
        better = {**first, "graph_sha256": "1"*64,
                  "native_spectral_error": first["native_spectral_error"]*.9,
                  "native_weighted_band_error_db": first["native_weighted_band_error_db"]*.9}
        self.assertEqual(review(before, before), 0)
        self.assertEqual(review(before, {slug: better}), 1)
        with self.assertRaisesRegex(ValueError, "different sets"):
            review(before, {})
        for key, value in (
            ("graph_sha256", first["graph_sha256"]), ("excerpt_sha256", "0"*64),
            ("frames", str(int(first["frames"])-1)), ("modal_waveform_similarity", -.5),
            ("native_spectral_error", first["native_spectral_error"]),
            ("native_weighted_band_error_db", first["native_weighted_band_error_db"]),
            ("native_envelope_similarity", .5), ("native_waveform_similarity", .5),
            ("native_stereo_error", .5), ("reference_mean_ratio", .61),
            ("modal_centered_spectral_error", .13),
        ):
            with self.subTest(key=key), self.assertRaises(ValueError):
                review(before, {slug: {**better, key: value}})
        with self.assertRaisesRegex(ValueError, "Diagnostic changed"):
            review(before, {slug: {**first, "native_energy_distance_ms": 987}})

    def test_reject_nonfinite_or_duplicate_scores(self):
        header, row, *_ = REPORT.read_text().splitlines()
        values = row.split(",")
        values[header.split(",").index("native_spectral_error")] = "nan"
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "measurements.csv"
            for body in ("", row+"\n"+row, ",".join(values)):
                path.write_text(header+"\n"+body)
                with self.assertRaises(ValueError):
                    read_results(path)
