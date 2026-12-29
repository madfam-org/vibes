"""Compare two independent graph renderings against verified CC0 excerpts (optional NumPy)."""

import argparse
import csv
import json
import struct
import subprocess
import sys
from functools import lru_cache
from pathlib import Path
from statistics import fmean

import numpy as np
from hyperobjects_sound import iter_catalog, read_complex, response

from excerpts import Excerpts
from projects.docs.importer.analysis import decode
from stage import COMMONS, ROOT

WINDOWS = (256, 1024, 4096)


def reference(raw):
    """Match the lab's monitor at native rate. Absolute playback gain cancels later."""
    x, rate = decode(raw)
    if rate != 44100:
        raise ValueError("This comparison requires a native 44,100 Hz reference.")
    mean = x.mean(axis=0)
    starts = np.ceil(np.arange(8)*len(x)/8).astype(int)
    sections = np.add.reduceat(x, starts, axis=0)
    center = (mean**2 > .01*np.mean(x*x, axis=0)) & (sections*mean > 0).all(axis=0)
    x -= np.where(center, mean, 0)
    edge = np.minimum(1, np.minimum(np.arange(len(x))/22, np.arange(len(x))[::-1]/221))
    return x*((1-np.cos(np.pi*edge))/2)[:, None]


def unit(x):
    return x/np.sqrt(np.sum(x*x)+1e-30)


def similarity(x, y):
    return float(np.sum(unit(x)*unit(y)))


def contour(x):
    return np.sqrt(np.add.reduceat(np.mean(x*x, axis=1), np.arange(0, len(x), 221)))


def magnitude(x, n):
    padded = np.pad(x, ((n//2, n//2), (0, 0)))
    frames = np.lib.stride_tricks.sliding_window_view(padded, n, axis=0)[::n//4]
    return np.abs(np.fft.rfft(frames*np.hanning(n+1)[:-1], axis=-1))


@lru_cache(maxsize=1)
def mel():
    """64 triangular power bands, spaced from 20 Hz to 20 kHz on a mel scale."""
    lo, hi = 2595*np.log10(1+np.array([20, 20000])/700)
    bounds = 700*(10**(np.linspace(lo, hi, 66)/2595)-1)
    hz = np.linspace(0, 22050, 513)[:, None]
    left = (hz-bounds[:-2])/(bounds[1:-1]-bounds[:-2])
    right = (bounds[2:]-hz)/(bounds[2:]-bounds[1:-1])
    return np.maximum(0, np.minimum(left, right))


def timing(x, y):
    """Compare energy distributions in time, keeping both channels on the same clock."""
    def distribution(signal):
        cumulative = np.cumsum(np.sum(signal**2, axis=1))
        return cumulative / max(float(cumulative[-1]), 1e-30)

    a, b = distribution(x), distribution(y)
    ms = 1000 / 44100
    return {
        "energy_distance_ms": float(np.sum(np.abs(a-b)) * ms),
        "first_tenth_error_ms": float(abs(np.searchsorted(a, .1) - np.searchsorted(b, .1)) * ms),
    }


def high_band(spectrum, n):
    """8–20 kHz power in dB relative to total frame power, pooled over time and channels."""
    hz = np.fft.rfftfreq(n, d=1/44100)
    power = np.sum(spectrum**2, axis=(0, 1))
    # A one-sided transform represents DC and Nyquist only once.
    power[[0, -1]] *= .5
    share = np.sum(power[(hz >= 8000) & (hz < 20000)]) / max(float(power.sum()), 1e-30)
    return float(10*np.log10(max(share, 1e-8)))


def align(x, y):
    # Preserve time alignment and stereo. The old modal probe was mono, often
    # shorter than the reference. Only that baseline gets duplication or padding.
    if y.shape[1] == 1 and x.shape[1] == 2:
        y = np.repeat(y, 2, axis=1)
    if len(y) != len(x):
        y = np.pad(y[:len(x)], ((0, max(0, len(x)-len(y))), (0, 0)))
    return y


def spectral_error(a, b):
    return float(np.sqrt(np.sum((a-b)**2)/np.sum(a*a)))


def mean_sensitivity(x, y):
    """Repeat only the spectral measurement after removing each channel mean."""
    y = align(x, y)
    x = unit(x-x.mean(axis=0))
    y = unit(y-y.mean(axis=0))
    if not np.any(x):
        raise ValueError("The reference is constant after centering.")
    return fmean(spectral_error(magnitude(x, n), magnitude(y, n)) for n in WINDOWS)


def mean_ratio(x):
    """RMS of the per-channel means relative to the RMS of the monitored reference."""
    return float(np.sqrt(np.mean(x.mean(axis=0)**2)/np.mean(x*x)))


def compare(x, y, *, diagnostics=False):
    x, y = unit(x), unit(align(x, y))
    errors = []
    extra = timing(x, y) if diagnostics else {}
    for n in WINDOWS:
        a, b = magnitude(x, n), magnitude(y, n)
        errors.append(spectral_error(a, b))
        if n == 1024:
            m, p = (np.sqrt(np.mean(s*s, axis=1) @ mel()) for s in (a, b))
            floor = m.max()*.001
            difference = np.abs(20*np.log10(np.maximum(m, floor)/np.maximum(p, floor)))
            weighted = float(np.sum(m*difference)/np.sum(m))
        if diagnostics and n == 4096:
            reference_db = high_band(a, n)
            extra["high_band_db"] = high_band(b, n)
            extra["high_band_delta_db"] = extra["high_band_db"] - reference_db
    return {
        "spectral_error": fmean(errors),
        "weighted_band_error_db": weighted,
        "envelope_similarity": similarity(contour(x), contour(y)),
        "waveform_similarity": similarity(x, y),
        "stereo_error": abs(similarity(x[:, 0], x[:, -1])-similarity(y[:, 0], y[:, -1])),
        **extra,
    }


def read_signal(pipe):
    channels, frames = struct.unpack("<II", pipe.read(8))
    if channels not in (1, 2) or not 1 <= frames <= 4*44100:
        raise ValueError("Invalid output shape.")
    floats = np.frombuffer(pipe.read(4*channels*frames), "<f4")
    if not np.all(np.isfinite(floats)) or not 0 < np.max(np.abs(floats)) <= .125001:
        raise ValueError("Invalid output level.")
    return floats.reshape(channels, frames).T.astype(float)


def measure(proc, source, recordings):
    slug = source["slug"]
    graph = dict(source["graph"])
    settings = graph.pop("meta")["study"]
    probe = {k: v for k, v in source.items() if k != "graph"}
    job = {"graph": graph, "study": settings, "modal": response(probe, settings["hz"])}
    proc.stdin.write((json.dumps(job, allow_nan=False)+"\n").encode())
    proc.stdin.flush()
    model, baseline = read_signal(proc.stdout), read_signal(proc.stdout)
    # Read the comparison audio only after rendering has finished.
    credit = recordings.describe(slug, source)
    x = reference(recordings.audio(slug))
    if model.shape != x.shape or np.any(model[[0, -1]]) or np.sqrt(np.mean(model**2)) > .025001:
        raise ValueError(f"Invalid native rendering for {slug}")
    result = {"slug": slug, "family": settings["family"], "frames": len(x),
              "channels": x.shape[1], "graph_sha256": credit["graph_sha256"],
              "source_sha256": credit["source_sha256"], "excerpt_sha256": credit["sha256"],
              "reference_mean_ratio": mean_ratio(x)}
    for key, signal in (("modal", baseline), ("native", model)):
        for name, value in compare(x, signal, diagnostics=True).items():
            result[f"{key}_{name}"] = value
        result[f"{key}_centered_spectral_error"] = mean_sensitivity(x, signal)
    return result


def audit(directory: Path, slugs: list[str]):
    pack = Excerpts(directory, COMMONS)
    if slugs and (len(slugs) != len(set(slugs)) or set(slugs)-pack.items.keys()):
        raise ValueError("Specify distinct slugs from the recording-based collection.")
    sources = ((read_complex(COMMONS/s/"project.json") for s in slugs)
               if slugs else iter_catalog(COMMONS))
    stats = []
    with subprocess.Popen(["node", str(ROOT/"audit_native.cjs")],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        for source in sources:
            if not source["graph"]["meta"].get("provenance"):
                continue
            row = measure(proc, source, pack)
            if not stats:
                writer = csv.DictWriter(sys.stdout, fieldnames=list(row), lineterminator="\n")
                writer.writeheader()
            writer.writerow(row)
            stats.append(row)
        proc.stdin.close()
        if proc.wait():
            raise RuntimeError("Renderer failed.")
    if {row["slug"] for row in stats} != set(slugs or pack.items):
        raise ValueError("Incomplete graph coverage.")
    before, after = (fmean(r[f"{kind}_spectral_error"] for r in stats) for kind in ("modal", "native"))
    improved = sum(r["native_spectral_error"] < r["modal_spectral_error"] for r in stats)
    print(f"{len(stats)} graphs · modal {before:.6f} · native {after:.6f} · {improved} improved",
          file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="separately verified pack from capture.py")
    parser.add_argument("--slug", action="append", default=[])
    args = parser.parse_args()
    audit(args.directory, args.slug)
