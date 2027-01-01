"""Verify the same-origin performance contract independently of optional media."""

import base64
import gzip
import hashlib
import json
import os
import re
import subprocess
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import read_complex
from hyperobjects_sound.graph import compile_program

import instruments
import portable
import server
import stage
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
        for folder, expected in (("projects", instruments.PLAYER_REVISION), ("vendor/spec", instruments.SPEC)):
            if (ROOT / folder / ".git").exists():
                commit = subprocess.check_output(["git", "-C", ROOT / folder, "rev-parse", "HEAD"]).decode().strip()
                self.assertEqual(expected, commit)
        self.assertEqual(set(instruments.rankings().values()), set(range(1, 51)))

    def test_graph_release_still_matches_the_solid_packs(self):
        # Hash the 62 published cartridge inputs at SOUNDS, independently of
        # the release that provides the player and the comparison report.
        digest = hashlib.sha256()
        for slug in sorted(portable.SOLVERS):
            for filename in ("project.json", "sound.graph.json", "docs/README.md"):
                digest.update((slug + "/" + filename + "\n").encode())
                digest.update(hashlib.sha256((ROOT / "projects" / slug / filename).read_bytes()).digest())
        self.assertEqual(digest.hexdigest(), "fd5f58902e60f7205e3f158b1531196c5c28d7e3becb19b2a8b414b465c033b0")

    def test_moving_range_is_bound_to_one_graph_without_creating_fixed_matches(self):
        path = ROOT / "projects/theremin"
        study = read_complex(path / "project.json")
        program = compile_program(study["graph"])
        graph = (path / "sound.graph.json").read_bytes()
        row = instruments.descriptor(study, program, canonical_json(program) + b"\n", graph)
        data = row["moving_range"]
        self.assertEqual((data["files"], data["regions"], data["windows"]), (6, 28, 4995))
        self.assertEqual((data["in_range"], data["below"], data["above"]), (4703, 170, 122))
        self.assertEqual(row["observations"], 0)
        self.assertNotIn("comparison", row)
        self.assertNotIn("validation", row)
        for key in ("source", "sha256", "slug"):
            self.assertIsNone(instruments.moving_range({**row, key: "other"}))

    def test_exploratory_comparisons_are_separate_and_pinned(self):
        reports, hashes = instruments.comparisons()
        self.assertEqual(set(reports), {"oud", "celesta", "pan-flute", "reed-organ",
                                        "mandolin", "baglama", "synthesizer"})
        for slug, report in reports.items():
            path = ROOT / "projects" / slug
            study = read_complex(path / "project.json")
            graph = (path / "sound.graph.json").read_bytes()
            program = compile_program(study["graph"])
            raw = canonical_json(program) + b"\n"
            self.assertEqual(hashes[slug]["program_sha256"], instruments.digest(raw))
            row = instruments.descriptor(study, program, raw, graph)
            self.assertNotIn("validation", row)
            self.assertEqual(row["comparison"], report)
            self.assertNotIn("comparison", instruments.descriptor(study, program, raw, graph + b"\n"))
            self.assertNotIn("comparison", instruments.descriptor(study, program, raw + b"\n", graph))
        self.assertEqual(reports["mandolin"]["window_ms"], 210)
        self.assertEqual((reports["mandolin"]["sources"], reports["mandolin"]["comparisons"]), (1, 8))
        self.assertEqual(reports["baglama"]["pitch_review"], 5)
        self.assertEqual(reports["synthesizer"]["clipped"], 2)
        self.assertEqual(reports["pan-flute"]["alternate"]["rise_ms"], 400)
        self.assertEqual(reports["reed-organ"]["alternate"]["rise_ms"], 1400)

    def test_exact_recording_credits_and_variants(self):
        reports, _ = instruments.position_evidence()
        records = [r for group in reports.values() for port, refs in group.get("references", {}).items()
                   for r in refs]
        self.assertEqual(len(records), 110)
        self.assertEqual(len({r["sha256"] for r in records}), 103)
        self.assertEqual(len({(r["sha256"], r.get("segment")) for r in records}), 110)
        for r in records:
            self.assertEqual(r["rise_window_ms"], 320 if r.get("segment") else 1400)
            for field in ("model_t90_ms", "source_t90_ms"):
                self.assertTrue(0 <= r[field] <= r["rise_window_ms"])
        self.assertTrue(all(r["licence"] == "CC0-1.0" and r["page"].startswith("https://") for r in records))
        self.assertEqual(sum(bool(r["review"]) for r in records), 17)
        for report in reports.values():
            for port, refs in report.get("references", {}).items():
                self.assertEqual(report["positions"][port]["exploratory"]["count"], len(refs))
        for takes in reports["celesta"]["references"].values():
            self.assertEqual({r["effort"] for r in takes}, {32, 84})
        source = [rows[0] for rows in reports["mandolin"]["references"].values()]
        self.assertEqual({r["segment"] for r in source}, set(range(1, 9)))
        self.assertEqual(len({r["sha256"] for r in source}), 1)
        for r in source:
            self.assertEqual(r["stop_frame"] - r["start_frame"], r["rate"] * 2 // 5)
        synth = reports["synthesizer"]
        note = synth["references"]["24"][0]
        self.assertEqual(note["id"], "freesound:299885")
        self.assertEqual(note["paths"]["saw"]["overlap"], 0.985434)
        self.assertEqual(note["paths"]["pulse"]["model_t90_ms"], 7.5)
        self.assertEqual(instruments.contact_totals(synth, "exploratory"), 4)

    def test_recording_preserves_the_two_measurement_windows(self):
        name, data, credits = next(x for x in instruments.comparison_studies() if x[0] == "notes")
        path = instruments.DOCS / "bench" / name / "measurements.csv"
        rows = instruments.checked_rows(path, data["measurements_sha256"])
        row = next(r for r in rows if r["instrument"] == "synthesizer" and r["status"] == "compared")
        credit = credits[row["id"]]
        study = data["summary"]["synthesizer"]
        # The 90% crossing can be later than the 740 ms spectral comparison.
        result = instruments.recording(dict(row, model_t90_ms="765"), credit, study)
        self.assertEqual(result["model_t90_ms"], 765)
        self.assertEqual(result["rise_window_ms"], 1400)
        for key, value in (("effort", "0"), ("source_t90_ms", "nan"), ("model_t90_ms", "1401"),
                           ("saw_model_t90_ms", "1401"), ("pulse_overlap", "1.01"),
                           ("rise_window_ms", "0"), ("window_ms", "210"), ("id", "unknown")):
            with self.subTest(key=key), self.assertRaises(ValueError):
                instruments.recording({**row, key: value}, credit, study)

    def test_credits_must_match_the_study(self):
        with TemporaryDirectory() as tmp:
            home = Path(tmp) / "bench" / "notes"
            home.mkdir(parents=True)
            source = instruments.DOCS / "bench" / "notes"
            (home / "snapshot.json").write_bytes((source / "snapshot.json").read_bytes())
            (home / "sources.jsonl").write_bytes((source / "sources.jsonl").read_bytes() + b" ")
            with patch.object(instruments, "DOCS", Path(tmp)):
                with self.assertRaisesRegex(ValueError, "Changed recording credits"):
                    list(instruments.comparison_studies())

    def test_bar_replay_and_pitch_omissions_have_separate_denominators(self):
        summary, models = instruments.pitch_omissions()
        self.assertEqual(set(models), instruments.BAR_REPLAYS)
        self.assertEqual((summary["all"]["matched"], summary["all"]["bands_db"]["improved"]), (109, 97))
        for slug in sorted(models):
            path = ROOT / "projects" / slug
            study = read_complex(path / "project.json")
            graph = (path / "sound.graph.json").read_bytes()
            program = compile_program(study["graph"])
            raw = canonical_json(program) + b"\n"
            row = instruments.descriptor(study, program, raw, graph)
            self.assertTrue(row["validation"]["replay"])
            self.assertEqual(row["development"], summary[slug])
            self.assertNotIn("comparison", row)
            self.assertNotIn("development", instruments.descriptor(study, program, raw, graph + b"\n"))
            self.assertNotIn("development", instruments.descriptor(study, program, raw + b"\n", graph))
            if slug == "xylophone":
                self.assertEqual(row["validation"]["pairs"], 6)
                self.assertEqual(row["development"]["matched"], 29)
                self.assertEqual(row["validation"]["bands_db"]["fit"], 9.3362)
                self.assertEqual(row["validation"]["pitch_cents"], 0.0146)

    def test_exact_position_coverage_and_separate_populations(self):
        reports, signatures = instruments.position_evidence()
        self.assertEqual(set(signatures), set(reports))
        ranked = [row for slug, row in reports.items() if slug in instruments.rankings()]
        for selection, models, contacts, expected in [
            (reports.values(), 51, 767, [2193, 547, 110, 121, 112]),
            (ranked, 41, 614, [1935, 478, 80, 24, 24]),
        ]:
            self.assertEqual(len(selection), models)
            self.assertEqual(sum(len(r["positions"]) for r in selection), contacts)
            keys = ["omitted", "reserved", "exploratory", "strikes", "longer"]
            self.assertEqual([sum(instruments.contact_totals(r, k) for r in selection) for k in keys], expected)
        for slug, row in reports.items():
            for port, tests in row["positions"].items():
                self.assertTrue(0 <= int(port) < signatures[slug]["positions"])
                for scores in tests.values():
                    self.assertGreater(scores["count"], 0)
                    self.assertTrue(0 <= scores["overlap"] <= 1)
                    self.assertGreaterEqual(min(scores["bands_db"], scores["level_db"]), 0)
        guitar = reports["classical-guitar"]["positions"]
        self.assertIn("0", guitar)
        self.assertNotIn("4", guitar)
        self.assertEqual(set(guitar["62"]), {"reserved", "balanced"})
        self.assertEqual(guitar["62"]["reserved"], {
            "count": 1, "bands_db": 6.307905, "level_db": 2.211398, "overlap": 0.973584,
        })
        rows = instruments.checked_rows(instruments.DOCS / "bench/balance/pairs.csv",
                                        instruments.playing_replay()["results_sha256"])
        match, = (r for r in rows if r["model"] == "classical-guitar" and r["port"] == "62" and r["fit"] == "1")
        self.assertEqual(guitar["62"]["balanced"], {
            "count": 1, **{name: float(match[name]) for name in instruments.METRICS}
        })
        hits = reports["marimba"]["strikes"]
        self.assertEqual((hits["early"]["pairs"], hits["full"]["pairs"]), (12, 3))
        self.assertEqual(hits["early"]["bands_db"]["improved"], 0)
        lyre = reports["lyre"]
        self.assertEqual((lyre["omission"]["matched"], lyre["omission"]["positions"]), (14, 1))
        self.assertEqual(instruments.contact_totals(lyre, "reserved"), 0)

    def test_electric_signal_paths_are_separate_and_bound_to_the_program(self):
        root = ROOT / "projects/electric-guitar"
        study = read_complex(root / "project.json")
        graph = (root / "sound.graph.json").read_bytes()
        program = compile_program(study["graph"])
        raw = canonical_json(program) + b"\n"
        live = instruments.descriptor(study, program, raw, graph)
        report = live["evidence"]
        paths = report["signals"]
        self.assertEqual(set(paths), {"main", "clean"})
        self.assertEqual(instruments.contact_totals(report, "omitted"), 180)
        self.assertEqual(report["omission"]["update"]["improved"], 155)
        self.assertEqual(report["omission"]["update"]["worse"], 25)
        for entry in paths.values():
            self.assertEqual(instruments.contact_totals(entry, "omitted"), 90)
            self.assertGreater(instruments.contact_totals(entry, "reserved"), 0)
        self.assertNotEqual(paths["main"], paths["clean"])
        for port, summary in report["positions"].items():
            for name, values in summary.items():
                n = sum(entry["positions"].get(port, {}).get(name, {}).get("count", 0)
                        for entry in paths.values())
                self.assertEqual(n, values["count"])
        # Losing the reserved fingerprint must also suppress the per-path table.
        with patch.object(instruments, "validated", return_value=None):
            stale = instruments.descriptor(study, program, raw, graph)["evidence"]
            for entry in [stale, *stale["signals"].values()]:
                self.assertEqual(instruments.contact_totals(entry, "reserved"), 0)
        self.assertGreater(instruments.contact_totals(paths["clean"], "reserved"), 0)
        self.assertNotIn("evidence", instruments.descriptor(study, program, raw, graph + b" "))

    def test_stale_inputs_do_not_inherit_position_scores(self):
        study = read_complex(GUITAR / "project.json")
        graph = (GUITAR / "sound.graph.json").read_bytes()
        program = compile_program(study["graph"])
        raw = canonical_json(program) + b"\n"
        for inputs in ((raw + b"\n", graph), (raw, graph + b"\n")):
            self.assertNotIn("evidence", instruments.descriptor(study, program, *inputs))
        with patch.object(instruments, "validated", return_value=None):
            row = instruments.descriptor(study, program, raw, graph)
            self.assertNotIn("62", row["evidence"]["positions"])
            self.assertEqual(instruments.contact_totals(row["evidence"], "omitted"), 30)
        row = instruments.descriptor(study, program, raw, graph)
        self.assertEqual(instruments.contact_totals(row["evidence"], "reserved"), 8)
        self.assertTrue(row["validation"]["replay"])

    def test_gesture_replay_tracks_the_exact_program_and_contact(self):
        replay = instruments.playing_replay()
        reports, signatures = instruments.position_evidence()
        self.assertEqual(replay["top_50"]["pairs"], 478)
        self.assertEqual(replay["all"]["pairs"], 547)
        self.assertGreater(replay["top_50_active"]["pairs"], 0)
        for slug, stats in replay["models"].items():
            with self.subTest(model=slug):
                self.assertEqual(replay["programs"][slug], signatures[slug])
                report = reports[slug]
                expected = stats["pairs"] if stats["tags"] else 0
                self.assertEqual(instruments.contact_totals(report, "balanced"), expected)
                for position in report["positions"].values():
                    if "balanced" in position:
                        self.assertEqual(position["balanced"]["count"], position["reserved"]["count"])
                if not expected:
                    continue
                row = {"slug": slug, "source": signatures[slug]["graph_sha256"],
                       "sha256": signatures[slug]["program_sha256"], "validation": {"pairs": expected}}
                instruments.attach_evidence(row)
                self.assertEqual(row["balance"], stats)
                self.assertTrue(row["validation"]["replay"])
                stale = {k: row[k] for k in ("slug", "source", "sha256")}
                instruments.attach_evidence(stale)
                self.assertNotIn("balance", stale)
                for path in [stale["evidence"], *stale["evidence"].get("signals", {}).values(),
                             *stale["evidence"].get("techniques", {}).values()]:
                    self.assertEqual(instruments.contact_totals(path, "balanced"), 0)
                    self.assertEqual(instruments.contact_totals(path, "reserved"), 0)
                self.assertEqual(instruments.contact_totals(report, "balanced"), expected)

    def test_reserved_scores_do_not_mix_the_articulations_of_one_note(self):
        reports, _ = instruments.position_evidence()
        viola = reports["viola"]
        self.assertEqual(viola["positions"]["4"]["reserved"]["count"], 4)
        pluck = viola["techniques"]["pizzicato"]["positions"]["4"]
        self.assertEqual(pluck["reserved"]["count"], 1)
        self.assertEqual(pluck["reserved"]["bands_db"], 8.750438)
        self.assertEqual(pluck["balanced"]["count"], 1)
        self.assertEqual(pluck["balanced"]["bands_db"], 8.643083)
        trumpet = reports["trumpet"]["techniques"]
        self.assertNotIn("reserved", trumpet["main"]["positions"].get("6", {}))
        self.assertEqual(trumpet["mute"]["positions"]["6"]["reserved"]["count"], 4)

    def test_changed_gesture_keeps_only_the_reference_study(self):
        reads = (instruments.playing_replay, instruments.position_evidence)
        try:
            with TemporaryDirectory() as tmp:
                changed = Path(tmp) / "profiles.mjs"
                changed.write_text("export const profiles = {};")
                with patch.dict(instruments.PLAYER, {"/instruments/playing/profiles.mjs": changed}):
                    for read in reads:
                        read.cache_clear()
                    self.assertIsNone(instruments.playing_replay())
                    output = Path(tmp) / "release"
                    with self.assertRaisesRegex(ValueError, "calibration replay"):
                        stage.check(output)
                    self.assertFalse(output.exists())
                    reports, _ = instruments.position_evidence()
                    self.assertEqual(sum(instruments.contact_totals(r, "balanced") for r in reports.values()), 0)
                    self.assertEqual(sum(instruments.contact_totals(r, "reserved") for r in reports.values()), 547)
        finally:
            for read in reads:
                read.cache_clear()

    def test_evidence_requires_exact_files_and_valid_positions(self):
        with TemporaryDirectory() as tmp:
            home = Path(tmp) / "bench" / "transfer"
            home.mkdir(parents=True)
            source = instruments.DOCS / "bench" / "transfer"
            info = json.loads((source / "snapshot.json").read_bytes())
            (home / "folds.csv").write_bytes(b"changed")
            (home / "snapshot.json").write_text(json.dumps(info))
            with patch.object(instruments, "DOCS", Path(tmp)):
                instruments.position_evidence.cache_clear()
                with self.assertRaisesRegex(ValueError, "Changed measurements"):
                    instruments.position_evidence()
                (home / "folds.csv").write_bytes((source / "folds.csv").read_bytes())
                info["programs"]["classical-guitar"]["positions"] = 0
                (home / "snapshot.json").write_text(json.dumps(info))
                with self.assertRaisesRegex(ValueError, "Unrecognised comparison position"):
                    instruments.position_evidence()

    def test_changed_audio_module_invalidates_all_reports(self):
        reports = (instruments.evaluations, instruments.comparisons, instruments.pitch_omissions,
                   instruments.position_evidence)
        try:
            with TemporaryDirectory() as tmp:
                noise = Path(tmp) / "noise.mjs"
                noise.write_text("// different player")
                with patch.dict(instruments.PLAYER, {"/instruments/player/noise.mjs": noise}):
                    for read in reports:
                        read.cache_clear()
                        self.assertEqual(read(), ({}, {}))
        finally:
            for read in reports:
                read.cache_clear()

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
        for url in ("/physical-spectrum.js", "/physical-compare.js", "/take-worker.js"):
            self.assertEqual(call(self.app, url, host="vibes.madfam.io")[0]["status"], 404)
            headers, code = call(self.app, url)
            self.assertEqual(headers["status"], 200)
            self.assertIn("javascript", headers["Content-Type"])
            self.assertEqual(code, (portable.WEB / url[1:]).read_bytes())
        for path in ("/instruments/player/probe.mjs", "/instruments/player/../design/catalogue.py"):
            self.assertEqual(call(self.app, path)[0]["status"], 404)
        for query in ("view=program", "slug=", "slug=a&slug=b", "slug=x&view=other", "slug=a&path=b"):
            self.assertEqual(call(self.app, query=query)[0]["status"], 400)
        for query in ("slug=../foo", "slug=finger-pluck", "slug=unknown"):
            self.assertEqual(call(self.app, query=query)[0]["status"], 404)

    def test_portable_numbers_match_the_prepared_index(self):
        raw = {"update": {"median_change": 0.0, "count": 2.0}, "label": "</script> · señal"}
        staged = json.loads(canonical_json(raw))
        encoded = portable._json(raw)
        self.assertEqual(encoded, portable._json(staged))
        self.assertNotIn("<", encoded)
        self.assertEqual(json.loads(encoded), raw)

    def test_portable_download_retains_exact_views_and_no_external_assets(self):
        query = "slug=classical-guitar&view=player"
        head, page = call(self.app, query=query)
        self.assertEqual(head["status"], 200)
        self.assertEqual(head["Content-Disposition"], 'attachment; filename="classical-guitar.offline.html"')
        self.assertEqual(head["Content-Type"], "text/html; charset=utf-8")
        self.assertEqual(int(head["Content-Length"]), len(page))
        self.assertEqual(call(self.app, query=query, method="HEAD"), (head, b""))
        self.assertEqual(call(self.app, query=query, host="vibes.madfam.io")[0]["status"], 404)
        self.assertEqual(call(self.app, query="view=player")[0]["status"], 400)
        self.assertEqual(call(self.app, query=query+"&port=1")[0]["status"], 400)
        self.assertEqual(call(self.app, query="slug=finger-pluck&view=player")[0]["status"], 404)
        self.assertEqual(page, portable.build(["classical-guitar"]))
        catalogue = json.loads(re.search(rb'id="catalogue">(.+?)</script>', page)[1])
        row, = catalogue["instruments"]
        self.assertEqual(row["sha256"], head["X-Vibes-Program"])
        self.assertEqual(catalogue["revision"], instruments.SOUNDS)
        self.assertEqual(catalogue["player_revision"], instruments.PLAYER_REVISION)
        self.assertEqual(head["X-Vibes-Player"], instruments.PLAYER_REVISION)
        self.assertEqual(len(catalogue["checks"]), 3)
        for view in instruments.VIEWS:
            key = "classical-guitar."+view+".json.gz"
            body = re.search(rb'id="'+re.escape(key.encode())+rb'">([A-Za-z0-9+/=]+)</script>', page)[1]
            raw = base64.b64decode(body, validate=True)
            # Zero timestamp, standard compression and no platform marker.
            self.assertEqual(raw[:10], bytes.fromhex("1f 8b 08 00 00 00 00 00 00 ff"))
            self.assertEqual(instruments.digest(raw), catalogue["checks"][key])
            self.assertEqual(gzip.decompress(raw), call(self.app, query="slug=classical-guitar&view="+view)[1])
        for tag in (b"script", b"style"):
            body = page.split(b"<"+tag+b">", 1)[1].split(b"</"+tag+b">", 1)[0]
            self.assertIn(b"'sha256-"+base64.b64encode(hashlib.sha256(body).digest())+b"'", page)
        self.assertIn(b"default-src 'none'", page)
        self.assertIn(b'id="point">{}</script>', page)
        self.assertIn(b'id="pTakeFile"', page)
        self.assertIn(portable.comparison_worker().encode(), page)
        self.assertNotIn(b"importScripts(", page)
        self.assertNotRegex(page, rb"""(?:<script src=|<link |fetch\(|/excerpts/|unsafe-eval|unsafe-inline)""")
        for notice in (b"GNU AFFERO GENERAL PUBLIC LICENSE", b"SIL OPEN FONT LICENSE",
                       b"Permission is hereby granted", b"Figtree", b"Amarante"):
            self.assertIn(notice, page)
        self.assertEqual(page.count(b"url(data:font/woff2;base64,"), 4)

    def test_collection_stream_can_be_sized_before_a_download(self):
        query = "view=collection"
        with patch.object(instruments.Programs, "read", side_effect=AssertionError("HEAD read a graph")):
            headers, body = call(self.app, query=query, method="HEAD")
        self.assertEqual(body, b"")
        self.assertEqual(headers["X-Vibes-Models"], "1")
        self.assertEqual(headers["Content-Disposition"], 'attachment; filename="Vibes-Lab.html"')
        actual, page = call(self.app, query=query)
        self.assertEqual(actual, headers)
        self.assertEqual(int(actual["Content-Length"]), len(page))
        self.assertEqual(int(actual["X-Vibes-Bytes"]), len(page))
        self.assertEqual(page, call(self.app, query="slug=classical-guitar&view=player")[1])
        self.assertEqual(call(self.app, query=query+"&slug=bell")[0]["status"], 400)
        self.assertEqual(call(self.app, query=query, host="vibes.madfam.io")[0]["status"], 404)

    def test_portable_selection_and_data_boundary(self):
        programs = instruments.Programs()
        for slug in ("classical-guitar", "bell"):
            root = ROOT / "projects" / slug
            item = read_complex(root / "project.json")
            programs.add(item, (root / "sound.graph.json").read_bytes())
        for slugs in ([], ["bell", "bell"], ["../bell"], ["unknown"]):
            with self.assertRaises(ValueError):
                portable.player(programs, slugs)
        label = "</script><script>alert(1)</script>@@packs@@"
        programs.rows["bell"]["name"]["en"] = label
        document = portable.Download(programs, ["bell", "classical-guitar"])
        chunks = list(document)
        self.assertGreater(len(chunks), 6)
        self.assertTrue(all(isinstance(data, bytes) for data in chunks))
        page = b"".join(chunks)
        self.assertEqual(document.size, len(page))
        self.assertEqual(page, portable.player(programs, ["bell", "classical-guitar"]))
        self.assertNotIn(label.encode(), page)
        index = json.loads(re.search(rb'id="catalogue">(.+?)</script>', page)[1])
        self.assertEqual([r["slug"] for r in index["instruments"]], ["bell", "classical-guitar"])
        self.assertEqual(index["instruments"][0]["name"]["en"], label)
        self.assertEqual(len(index["checks"]), 6)
        only = portable.player(programs, ["bell"])
        self.assertNotIn(b'classical-guitar.program.json.gz', only)
        programs.local["bell.nodes.json.gz"] = b"damaged"
        with self.assertRaisesRegex(ValueError, "digest"):
            portable.player(programs, ["bell"])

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
            for query in ("", "view=collection", "slug=classical-guitar", "slug=classical-guitar&view=nodes",
                          "slug=classical-guitar&view=player"):
                with self.subTest(query=query):
                    headers, payload = call(prepared, query=query)
                    expected_headers, expected = call(self.app, query=query)
                    self.assertEqual(headers, expected_headers)
                    # Avoid a multi-megabyte tuple diff on a one-byte mismatch.
                    self.assertEqual(payload, expected)
            (directory / "instruments/classical-guitar.program.json.gz").write_bytes(b"damaged")
            self.assertEqual(call(prepared, query="slug=classical-guitar")[0]["status"], 503)
            self.assertEqual(call(prepared, query="slug=classical-guitar&view=player")[0]["status"], 503)


if __name__ == "__main__":
    unittest.main()
