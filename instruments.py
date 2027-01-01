"""Stage one performance network per sound graph, with its source and wiring.

The public JSON program is byte-identical to the input of the Nuit player.
No meshes, scientific Python stack, recording store or compiler on request.
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
import math
import re
from functools import lru_cache
from pathlib import Path
from statistics import median

from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound.graph import compile_program

from projects.docs.instruments.design.catalogue import default_port

# Keep solid packs, saved graph links and compiled programs on the same
# release. The projects checkout supplies the compatible player and study.
SOUNDS = "92bd6e3c8fde603daa2d3503355d00079f51c599"
PLAYER_REVISION = "745773b98c104442ad3ba4cceadb35fe78280aaa"
SPEC = "e13c4e7f87bc246eda9b32d32227d8ffb1f41d58"
UPSTREAM = "https://github.com/madfam-org/sound-hyperobjects"
DOCS = Path(__file__).resolve().parent / "projects/docs/instruments"
PLAYER = {
    f"/instruments/player/{name}.mjs": DOCS / "player" / f"{name}.mjs"
    for name in ("audio", "math", "motion", "noise", "perform", "phrasing", "response", "sources", "strings")
}
PLAYING = ("stroke", "profiles", "balance", "gesture")
PLAYER.update({
    f"/instruments/playing/{name}.mjs": DOCS / "playing" / f"{name}.mjs"
    for name in PLAYING
})
VIEWS = ("program", "graph", "nodes")
BAR_REPLAYS = frozenset({"glockenspiel", "marimba", "vibraphone", "xylophone"})


def digest(data):
    return hashlib.sha256(data).hexdigest()


def player_matches(hashes):
    """The original studies identify the nine modules of the reference player."""
    return all(hashes.get("player/" + path.name) == digest(path.read_bytes())
               for key, path in PLAYER.items() if key.startswith("/instruments/player/"))


@lru_cache(maxsize=1)
def playing_replay():
    """The calibrated replay also identifies every module in the gesture layer."""
    path = DOCS / "bench/balance/snapshot.json"
    if not path.is_file():
        return None
    report = json.loads(path.read_bytes())
    hashes = report["method_sha256"]
    if not all(hashes.get(url.removeprefix("/instruments/")) == digest(path.read_bytes())
               for url, path in PLAYER.items()):
        return None
    if (set(report["models"]) != set(report["programs"])
            or digest((DOCS / "evaluation/pairs.csv").read_bytes()) != hashes["evaluation/pairs.csv"]):
        raise ValueError("Unmatched calibration replay.")
    return report


def tested(row, signatures):
    expected = signatures.get(row["slug"], {})
    return expected.get("program_sha256") == row["sha256"] and expected.get("graph_sha256") == row["source"]


@lru_cache(maxsize=1)
def pitch_omissions():
    path = DOCS / "bench/mallets/folds.json"
    if not path.is_file():
        return {}, {}
    report = json.loads(path.read_bytes())
    if not player_matches(report["method_sha256"]):
        return {}, {}
    return report["summary"], report["models"]


def comparison_studies():
    """Keep each published exploratory study bound to its own player and ledger."""
    seen = set()
    for name in ("observations", "notes"):
        folder = DOCS / "bench" / name
        if not folder.is_dir():
            continue
        data = json.loads((folder / "snapshot.json").read_bytes())
        if not player_matches(data["method_sha256"]):
            continue
        models = set(data["programs"])
        if models != data["summary"].keys() or seen & models:
            raise ValueError("Ambiguous exploratory comparison.")
        seen.update(models)
        ledger = (folder / "sources.jsonl").read_bytes()
        if digest(ledger) != data["source_lock"]:
            raise ValueError("Changed recording credits.")
        lines = ledger.splitlines()
        credits = {item["id"]: item for item in map(json.loads, lines)}
        if len(credits) != len(lines):
            raise ValueError("Duplicate recording credit.")
        yield name, data, credits


@lru_cache(maxsize=1)
def comparisons():
    reports, signatures = {}, {}
    for name, data, _ in comparison_studies():
        for slug, report in data["summary"].items():
            reports[slug] = {"study": name, "window_ms": 740, **report}
        signatures.update(data["programs"])
    return reports, signatures


def checked_rows(path, expected):
    data = path.read_bytes()
    if digest(data) != expected:
        raise ValueError(f"Changed measurements in {path.name}.")
    return csv.DictReader(io.StringIO(data.decode("utf-8-sig")))


METRICS = ("bands_db", "level_db", "overlap")


def recording(row, credit, study):
    """One reference per observation, including multiple efforts or segments."""
    if (credit["id"] != row["id"] or credit["instrument"] != row["instrument"]
            or credit["sha256"] != row["sha256"]
            or credit["licence"] != "CC0-1.0"
            or not credit["page"].startswith(("https://freesound.org/", "https://opengameart.org/"))):
        raise ValueError("Wrong recording credit.")
    item = {k: credit[k] for k in ("id", "creator", "page", "encoding", "licence", "sha256")}
    if "editor" in credit:
        item["editor"] = credit["editor"]
    effort = int(row["effort"])
    if not 1 <= effort <= 100 or credit.get("effort", effort) != effort:
        raise ValueError("Wrong recording effort.")
    # The rise calculation can extend beyond the level and spectral window.
    window = int(row["rise_window_ms"])
    times = {k: float(row[k]) for k in ("source_t90_ms", "model_t90_ms")}
    if window <= 0 or any(not 0 <= t <= window for t in times.values()):
        raise ValueError("Invalid rise measurement.")
    item.update(label=credit.get("title") or credit["label"], effort=effort,
                review=row["review"], rise_window_ms=window, **times)
    if "segments" in credit:
        member = int(row["segment"])
        if not 1 <= member <= len(credit["segments"]):
            raise ValueError("Unknown recording segment.")
        segment = credit["segments"][member - 1]
        if any(int(row[key]) != segment[key] for key in ("start", "stop")):
            raise ValueError("Wrong recording segment.")
        item.update(segment=member, start_frame=segment["start"], stop_frame=segment["stop"],
                    rate=credit["rate"])
    if int(row.get("window_ms", 740)) != study.get("window_ms", 740):
        raise ValueError("Wrong comparison window.")
    # Variants compare exactly the same source. Never add them to the sample count.
    for path in study.get("paths", {}):
        if path not in ("saw", "pulse") or row["instrument"] != "synthesizer":
            raise ValueError("Unknown oscillator balance.")
        values = {key: float(row[path + "_" + key]) for key in (*METRICS, "model_t90_ms")}
        if (not all(math.isfinite(x) and x >= 0 for x in values.values())
                or values["overlap"] > 1 or values["model_t90_ms"] > window):
            raise ValueError("Invalid oscillator comparison.")
        item.setdefault("paths", {})[path] = values
    return item


def contact_totals(report, key):
    return sum(c.get(key, {}).get("count", 0) for c in report["positions"].values())


@lru_cache(maxsize=1)
def position_evidence():
    """Summarise exact contacts at build time. Keep each test population separate."""
    reports, signatures, samples = {}, {}, {}

    def add_models(models):
        for slug, signature in models.items():
            if signatures.setdefault(slug, signature) != signature:
                raise ValueError("Studies refer to different programs.")
            reports.setdefault(slug, {"positions": {}})

    def record(slug, row, key, prefix=""):
        port = int(row["port"])
        if not 0 <= port < signatures[slug]["positions"]:
            raise ValueError("Unrecognised comparison position.")
        values = tuple(float(row[prefix + field]) for field in METRICS)
        if not all(math.isfinite(v) and v >= 0 for v in values) or values[2] > 1:
            raise ValueError("Invalid comparison result.")
        # Keep the all-source median for existing API consumers. Use the
        # individual observations for each articulation or signal path.
        samples.setdefault((slug, "", str(port), key), []).append(values)
        if key in ("omitted", "reserved", "balanced"):
            path = row["technique"]
            if slug == "electric-guitar" and path not in ("main", "clean"):
                raise ValueError("Unknown electric guitar signal path.")
            if not path or not all(c in "abcdefghijklmnopqrstuvwxyz_" for c in path):
                raise ValueError("Invalid technique name.")
            samples.setdefault((slug, path, str(port), key), []).append(values)

    bench = DOCS / "bench"
    path = bench / "transfer/snapshot.json"
    if path.is_file():
        data = json.loads(path.read_bytes())
        if player_matches(data["method_sha256"]):
            add_models(data["programs"])
            for slug, stats in data["models"].items():
                omission = {k: stats[k] for k in ("observations", "matched", "matched_groups", "positions", "pitched")}
                # Calibration off/on is a different comparison from the change of player.
                if stats["matched"]:
                    for metric in METRICS:
                        score = stats[metric]
                        omission[metric] = {"base": score["base"], "current": score["current"]}
                    omission["improved"] = stats["bands_db"]["calibration"]["improved"]
                    omission["update"] = stats["bands_db"]["update"]
                reports[slug]["omission"] = omission
            for row in checked_rows(path.with_name("folds.csv"), data["results_sha256"]):
                if row["port"]:
                    record(row["model"], row, "omitted", "current_")

            review = DOCS / "evaluation/snapshot.json"
            if review.is_file():
                snapshot = json.loads(review.read_bytes())
                if player_matches(snapshot["analysis"]):
                    for row in checked_rows(review.with_name("pairs.csv"), snapshot["metrics"]):
                        if row["fit"] == "1" and row["model"] in data["programs"]:
                            record(row["model"], row, "reserved")
                    replay = playing_replay()
                    if replay:
                        add_models(replay["programs"])
                        for row in checked_rows(bench / "balance/pairs.csv", replay["results_sha256"]):
                            slug = row["model"]
                            if row["fit"] == "1" and replay["models"][slug]["tags"]:
                                record(slug, row, "balanced")

    for name, data, credits in comparison_studies():
        add_models(data["programs"])
        path = bench / name / "measurements.csv"
        observed = set()
        for row in checked_rows(path, data["measurements_sha256"]):
            if row["status"] != "compared":
                continue
            slug = row["instrument"]
            record(slug, row, "exploratory")
            credit = recording(row, credits[row["id"]], data["summary"][slug])
            identity = (credit["sha256"], credit.get("segment"))
            if identity in observed:
                raise ValueError("Duplicate recording comparison.")
            observed.add(identity)
            sources = reports[slug].setdefault("references", {})
            sources.setdefault(row["port"], []).append(credit)
        for slug, study in data["summary"].items():
            references = reports[slug].get("references", {})
            if (len(references) != study["positions"]
                    or sum(map(len, references.values())) != study["comparisons"]):
                raise ValueError("Wrong number of referenced positions.")

    path = bench / "strikes/snapshot.json"
    if path.is_file():
        data = json.loads(path.read_bytes())
        if player_matches(data["code"]):
            add_models(data["programs"])
            for slug, stats in data["instruments"].items():
                reports[slug]["strikes"] = stats
            for row in checked_rows(path.with_name("measurements.csv"), data["measurements_sha256"]):
                if row["status"] == "matched":
                    if row["current_early_bands_db"]:
                        record(row["instrument"], row, "strikes", "current_early_")
                    if row["current_full_bands_db"]:
                        record(row["instrument"], row, "longer", "current_full_")

    # A main-only study already has a complete table. Avoid duplicating
    # those rows in the public catalogue and each portable file.
    split = {slug for slug, tag, _, _ in samples if tag and tag != "main"}
    for (slug, signal, port, key), observations in samples.items():
        if signal and slug not in split:
            continue
        scores = {k: round(median(v), 6) for k, v in zip(METRICS, zip(*observations), strict=True)}
        report = reports[slug]
        if signal:
            group = "signals" if slug == "electric-guitar" else "techniques"
            report = report.setdefault(group, {}).setdefault(signal, {"positions": {}})
        contacts = report["positions"].setdefault(port, {})
        contacts[key] = {"count": len(observations), **scores}

    for report in reports.values():
        paths = report.get("signals") or report.get("techniques")
        if paths:
            for port, tests in report["positions"].items():
                for key, summary in tests.items():
                    if key not in ("omitted", "reserved", "balanced"):
                        continue
                    count = sum(path["positions"].get(port, {}).get(key, {}).get("count", 0)
                                for path in paths.values())
                    if count != summary["count"]:
                        raise ValueError("Incomplete comparison by playing technique.")
        if "omission" in report:
            omission = report["omission"]
            if (contact_totals(report, "omitted") != omission["matched"]
                    or sum("omitted" in p for p in report["positions"].values()) != omission["positions"]):
                raise ValueError("Wrong number of grouped comparisons.")
        for part in [report, *(paths or {}).values()]:
            for tests in part["positions"].values():
                if "balanced" in tests and tests["balanced"]["count"] != tests.get("reserved", {}).get("count"):
                    raise ValueError("Different positions or techniques in calibration replay.")
        if "strikes" in report:
            for tag, window in (("strikes", "early"), ("longer", "full")):
                if contact_totals(report, tag) != report["strikes"][window]["pairs"]:
                    raise ValueError("Wrong number of independent strikes.")
    return reports, signatures


def attach_evidence(row):
    reports, models = position_evidence()
    if not tested(row, models):
        return
    evidence = reports[row["slug"]]
    reserved = contact_totals(evidence, "reserved")
    if reserved:
        # The reserved replay has its own commit-independent program fingerprint.
        validation = row.get("validation")
        if not validation:
            def without_reserved(data):
                contacts = {p: {k: v for k, v in tests.items() if k not in ("reserved", "balanced")}
                            for p, tests in data["positions"].items()}
                return {**data, "positions": {p: v for p, v in contacts.items() if v}}

            evidence = without_reserved(evidence)
            for group in ("signals", "techniques"):
                if group in evidence:
                    evidence[group] = {k: without_reserved(v) for k, v in evidence[group].items()}
        elif validation["pairs"] != reserved:
            raise ValueError("Wrong number of reserved comparisons.")
        else:
            # Every score in this partition has appeared in a prior release.
            # Keep this distinction even when a particular model is unchanged.
            validation["replay"] = True
            replay = playing_replay()
            if replay and tested(row, replay["programs"]):
                stats = replay["models"][row["slug"]]
                if stats["tags"]:
                    if contact_totals(evidence, "balanced") != stats["pairs"] or stats["pairs"] != reserved:
                        raise ValueError("Incomplete calibration replay.")
                    row["balance"] = stats
    row["evidence"] = evidence


@lru_cache(maxsize=1)
def rankings():
    with (DOCS / "selection/comparison.csv").open(encoding="utf-8") as f:
        return {r["representative"]: int(r["rank"]) for r in csv.DictReader(f) if int(r["rank"]) <= 50}


@lru_cache(maxsize=1)
def evaluations():
    directory = DOCS / "evaluation"
    if not directory.is_dir():
        return {}, {}
    summary = json.loads((directory / "summary.json").read_bytes())
    snapshot = json.loads((directory / "snapshot.json").read_bytes())
    if not player_matches(snapshot["analysis"]):
        return {}, {}
    return summary["models"], snapshot["instruments"]


def validated(slug, program):
    """Local graph edits must never inherit scores for a different instrument."""
    results, checks = evaluations()
    if slug not in results:
        return None
    net = program["instrument"]
    # Same comparison as design.evaluate.snapshot, excluding only the promotion commit.
    ref = {k: v for k, v in net["origin"].items() if k != "commit"}
    frozen = {**program, "instrument": {**net, "origin": ref}}
    return results[slug] if digest(canonical_json(frozen)) == checks[slug] else None


def physical(source):
    return "physical" in source["graph"].get("meta", {}).get("study", {}).get("tags", [])


def wiring(graph, net):
    """Trace compiler references back to socket IDs, even for unisons or shuffled nodes."""
    owners = {id(node["params"]["system"]): node["id"] for node in graph["nodes"]
              if "system" in node.get("params", {})}
    links = [{k: node[k] for k in ("id", "type", "inputs") if k in node} for node in graph["nodes"]]
    return {"nodes": links, "outputs": graph["outputs"],
            "elements": [owners[id(system)] for system in net["systems"]]}


def moving_range(row):
    """Account for moving effects without matching them to fixed positions."""
    folder = DOCS / "bench/aerial"
    if row["slug"] != "theremin" or not folder.is_dir():
        return None
    study = json.loads((folder / "snapshot.json").read_bytes())
    if not tested(row, {"theremin": study["program"]}):
        return None
    ledger = (folder / "sources.jsonl").read_bytes()
    if digest(ledger) != study["sources_sha256"]:
        raise ValueError("Changed moving sound credits.")
    credits = [json.loads(line) for line in ledger.splitlines()]
    rows = list(checked_rows(folder / "regions.csv", study["regions_sha256"]))
    ids = {r["id"] for r in rows}
    if (len(ids) != len(credits) or ids != {c["id"] for c in credits}
            or any(c["licence"] != "CC0-1.0" or c["creator"] != "realtheremin" for c in credits)):
        raise ValueError("Missing or incompatible moving sound credit.")
    counts = {key: sum(int(r[key]) for r in rows)
              for key in ("windows", "below", "above", "within_50c_of_peak")}
    counts.update(files=len(credits), regions=len(rows),
                  in_range=counts["windows"] - counts["below"] - counts["above"])
    if counts != study["summary"]:
        raise ValueError("Changed pitch coverage.")
    return {**counts, "limits_hz": study["limits_hz"], "creator": credits[0]["creator"]}


def descriptor(item, program, raw, graph):
    net = program["instrument"]
    slug = item["slug"]
    ref = net["origin"]
    if (ref["slug"] != slug or item["licence"] != "MIT" or ref["status"] != "unmeasured"
            or not re.fullmatch(r"[a-z0-9-]+", slug)):
        raise ValueError("Unexpected instrument identity.")
    response = net["response"]
    validation = validated(slug, program)
    row = {
        "slug": slug, "name": item["name"], "rank": rankings().get(slug),
        "family": net["family"], "action": net["actuator"]["kind"],
        "ports": len(net["ports"]), "elements": len(net["systems"]),
        "calibration": response.get("relation", "model"), "observations": len(response.get("ids", [])),
        "assembly": ref["commit"], "sha256": digest(raw), "bytes": len(raw), "source": digest(graph),
        "start": default_port(net), "nodes": len(item["graph"]["nodes"]),
    }
    if validation and validation["pairs"]:
        compare = {"pairs": validation["pairs"], "pitch_cents": validation["pitch_cents"].get("median")}
        for metric in ("bands_db", "level_db", "overlap"):
            compare[metric] = {k: validation[metric][k]["median"] for k in ("base", "fit")}
        # These four groups were excluded from fitting. Their first results
        # helped identify the decay issue, so label later runs as replays.
        if slug in BAR_REPLAYS:
            compare["replay"] = True
            development, models = pitch_omissions()
            if slug in development and tested(row, models):
                row["development"] = development[slug]
        row["validation"] = compare
    # Exploratory notes were measured on different instruments and never
    # used for a fit. Only display them on the exact tested revision.
    trials, signatures = comparisons()
    if slug in trials and tested(row, signatures):
        row["comparison"] = trials[slug]
    if coverage := moving_range(row):
        row["moving_range"] = coverage
    attach_evidence(row)
    return row


class Programs:
    """Cache gzip objects at build time. Retain only descriptors and digests in production."""

    def __init__(self):
        self.rows = {}
        self.local = {}
        self.directory = None
        self.checks = {}

    def add(self, item, graph, directory=None):
        program = compile_program(item["graph"])
        net = program["instrument"]
        raw = canonical_json(program) + b"\n"
        row = descriptor(item, program, raw, graph)
        slug = row["slug"]
        self.rows[slug] = row
        topology = canonical_json(wiring(item["graph"], net)) + b"\n"
        for view, data in (("program", raw), ("graph", graph), ("nodes", topology)):
            key = slug + "." + view + ".json.gz"
            # Avoid the platform-specific OS field emitted by gzip.compress
            # with mtime=0 on Python 3.12. Portable digests cover the header.
            stream = io.BytesIO()
            with gzip.GzipFile(filename="", mode="wb", fileobj=stream, compresslevel=6, mtime=0) as file:
                file.write(data)
            body = stream.getvalue()
            self.checks[key] = digest(body)
            if directory is None:
                self.local[key] = body
            else:
                self.directory = directory / "instruments"
                self.directory.mkdir(exist_ok=True)
                with (self.directory / key).open("xb") as f:
                    f.write(body)

    def index(self):
        rows = sorted(self.rows.values(), key=lambda r: (r["rank"] or 51, r["slug"]))
        return {"revision": SOUNDS, "player_revision": PLAYER_REVISION, "compiler": SPEC,
                "upstream": UPSTREAM, "instruments": rows}

    def save(self, directory, revision):
        manifest = {"build": revision, "checks": self.checks, **self.index()}
        (directory / "instruments.json").write_bytes(canonical_json(manifest) + b"\n")

    @classmethod
    def open(cls, directory, revision, sources, origins):
        self = cls()
        info = json.loads((directory / "instruments.json").read_bytes())
        self.directory = directory / "instruments"
        self.checks = info["checks"]
        self.rows = {row["slug"]: row for row in info["instruments"]}
        expected = {r["slug"] for r in sources if physical(r)}
        if (self.rows.keys() != expected or info["build"] != revision or self.directory.is_symlink()
                or self.index() != {k: info[k] for k in self.index()}
                or set(self.checks) != {f"{s}.{v}.json.gz" for s in expected for v in VIEWS}):
            raise ValueError("Instrument index mismatch.")
        for slug, row in self.rows.items():
            if not re.fullmatch(r"[a-z0-9-]+", slug) or origins[slug] != row["source"]:
                raise ValueError("Unexpected instrument source.")
        return self

    def _object(self, slug, view):
        if slug not in self.rows or view not in VIEWS:
            raise ValueError("Unknown instrument or view.")
        key = f"{slug}.{view}.json.gz"
        if self.directory is None:
            return key, self.local[key]
        path = self.directory / key
        if path.is_symlink() or not path.is_file():
            raise ValueError("Missing program.")
        return key, path

    def compressed_size(self, slug, view):
        """A collection HEAD needs lengths, never the whole set of payloads."""
        _, obj = self._object(slug, view)
        return len(obj) if isinstance(obj, bytes) else obj.stat().st_size

    def read(self, slug, view, compressed):
        key, obj = self._object(slug, view)
        data = obj if isinstance(obj, bytes) else obj.read_bytes()
        if digest(data) != self.checks[key]:
            raise ValueError("Unexpected instrument digest.")
        return data if compressed else gzip.decompress(data)
