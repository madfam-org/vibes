"""Compare audit_native.py measurements of the same individually credited intervals."""

import argparse
import csv
import math
from pathlib import Path
from statistics import fmean

LOWER = ("spectral_error", "weighted_band_error_db", "stereo_error")
HIGHER = ("waveform_similarity", "envelope_similarity")
DIAGNOSTICS = ("energy_distance_ms", "first_tenth_error_ms", "high_band_db", "high_band_delta_db")
INTERVAL = ("family", "frames", "channels", "source_sha256", "excerpt_sha256")
# Different math libraries can differ in their last few floating point digits.
TOLERANCE = 1e-10


def read_results(path):
    scores = {}
    with path.open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            slug = row["slug"]
            if not slug or slug in scores or row["channels"] not in ("1", "2"):
                raise ValueError(f"Invalid or repeated study in {path}: {slug}")
            detailed = "native_energy_distance_ms" in row
            if "reference_mean_ratio" in row:
                ratio = float(row["reference_mean_ratio"])
                if not 0 <= ratio <= 1+TOLERANCE:
                    raise ValueError(f"Invalid channel mean for {slug}")
                row["reference_mean_ratio"] = ratio
                for field in ("native_centered_spectral_error", "modal_centered_spectral_error"):
                    centered = float(row.get(field, "nan"))
                    if not math.isfinite(centered) or centered < 0:
                        raise ValueError(f"Invalid {field} for {slug}")
                    row[field] = centered
            for prefix in ("modal_", "native_"):
                for key in LOWER + HIGHER:
                    value = float(row[prefix+key])
                    if not math.isfinite(value) or (value < 0 if key in LOWER else abs(value) > 1+TOLERANCE):
                        raise ValueError(f"Invalid {prefix+key} for {slug}")
                    row[prefix+key] = value
                if detailed:
                    for key in DIAGNOSTICS:
                        value = float(row[prefix+key])
                        if not math.isfinite(value) or (key.endswith("_ms") and value < 0):
                            raise ValueError(f"Invalid {prefix+key} for {slug}")
                        row[prefix+key] = value
            scores[slug] = row
    if not scores:
        raise ValueError(f"No measurements in {path}")
    return scores


def review(before, after):
    """Return changed graph count. A single regression fails the comparison."""
    if before.keys() != after.keys():
        raise ValueError("The comparisons cover different sets of studies.")
    changed = 0
    for slug, row in after.items():
        old = before[slug]
        if any(old[k] != row[k] for k in INTERVAL):
            raise ValueError(f"Reference interval changed for {slug}")
        update = row["graph_sha256"] != old["graph_sha256"]
        changed += update
        if "reference_mean_ratio" in old and "reference_mean_ratio" in row:
            if abs(row["reference_mean_ratio"] - old["reference_mean_ratio"]) > TOLERANCE:
                raise ValueError(f"Reference mean changed for {slug}")
        for key in DIAGNOSTICS + ("centered_spectral_error",):
            for prefix in (("modal_",) if update else ("modal_", "native_")):
                name = prefix+key
                if name in old and name in row and abs(row[name] - old[name]) > TOLERANCE:
                    raise ValueError(f"Diagnostic changed for {slug} on {name}")
        for key in LOWER + HIGHER:
            if key == "stereo_error" and row["channels"] == "1":
                continue
            if abs(row["modal_"+key] - old["modal_"+key]) > TOLERANCE:
                raise ValueError(f"Modal baseline changed for {slug} on {key}")
            delta = row["native_"+key] - old["native_"+key]
            improvement = delta if key in HIGHER else -delta
            if not update and abs(delta) > TOLERANCE:
                raise ValueError(f"Same graph rendered differently for {slug} on {key}")
            if update and key in LOWER[:2] and improvement <= 0:
                raise ValueError(f"No improvement for {slug} on {key}")
            if improvement < -TOLERANCE:
                raise ValueError(f"Regression for {slug} on {key}")
    return changed


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("current", type=Path)
    args = parser.parse_args()
    before, after = read_results(args.previous), read_results(args.current)
    changed = review(before, after)
    print(f"{len(after)} comparisons · {changed} updated graphs")
    for key in LOWER + HIGHER:
        keys = [s for s in after if key != "stereo_error" or after[s]["channels"] == "2"]
        if keys:
            means = [fmean(scores[s]["native_"+key] for s in keys) for scores in (before, after)]
            print(f"{key} ({len(keys)})  {means[0]:.8f} → {means[1]:.8f}")
