"""Build the external CC0 excerpt pack from the sound commons' locked sources."""

import argparse
import io
import json
import struct
import subprocess
import tempfile
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from projects.docs.importer import sources

ROOT = Path(__file__).resolve().parent
LOCK = ROOT / "excerpts.sha256"


def _info(credit, start, end):
    """RIFF INFO for attribution when a WAV travels without its JSON descriptor."""
    def chunk(key, text):
        value = text.encode("utf-8") + b"\0"
        return key + struct.pack("<I", len(value)) + value + b"\0" * (len(value) % 2)

    note = f"Frames [{start}, {end}) of {credit['member']}. {credit['url']}"
    if "dataset" in credit:
        dataset = credit["dataset"]
        note += (f" Selected via {dataset['title']} by {dataset['creator']}. "
                 f"{dataset['source']} / {dataset['licence']} {dataset['licence_url']}. "
                 "Selection and excerpt by Vibes.")
    elif "credits" in credit:
        note += " " + credit["credits"]
    info = (b"INFO" + chunk(b"IART", credit["creator"]) + chunk(b"ISRC", credit["library"])
            + chunk(b"ICOP", f"Recording: {credit['licence']} {credit['licence_url']}")
            + chunk(b"ICMT", note))
    return b"LIST" + struct.pack("<I", len(info)) + info


def excerpt(raw, credit):
    """Copy exactly the graph's half-open frame interval. Discard upstream container tags."""
    analysis = credit["analysis"]
    start, end = analysis["start_frame"], analysis["end_frame"]
    with wave.open(io.BytesIO(raw)) as src:
        channels, width, rate, frames = src.getparams()[:4]
        if (credit["licence"] != "CC0-1.0" or analysis["method"] != "modal-sketch-v1"
                or (channels, rate, frames) != (analysis["channels"], analysis["rate_hz"],
                                                analysis["source_frames"])
                or channels not in (1, 2) or width not in (2, 3) or rate != 44100
                or not 0 <= start < end <= frames or end - start > rate * 4):
            raise ValueError("Unexpected source format, rights or analysis window.")
        src.setpos(start)
        pcm = src.readframes(end - start)
    if len(pcm) != (end - start) * channels * width:
        raise ValueError("Truncated source audio.")
    stream = io.BytesIO()
    with wave.open(stream, "wb") as dst:
        dst.setparams((channels, width, rate, 0, "NONE", "not compressed"))
        dst.writeframes(pcm)
    data = stream.getvalue() + _info(credit, start, end)
    data = b"RIFF" + struct.pack("<I", len(data) - 8) + data[8:]
    return data, {
        "sha256": sources.sha(data), "pcm_sha256": sources.sha(pcm), "bytes": len(data),
        "bits": width * 8, "channels": channels, "rate_hz": rate,
        "start_frame": start, "end_frame": end, "source_sha256": credit["sha256"],
    }


def _retry(fetch):
    # Slow down on a busy provider. A digest or rights failure is terminal.
    for delay in (5, 15, 60, 120, None):
        try:
            return fetch()
        except subprocess.CalledProcessError:
            if delay is None:
                raise
            time.sleep(delay)


def capture(output: Path, cache: Path | None = None):
    if output.resolve().is_relative_to(ROOT):
        raise ValueError("Choose an output directory outside the checkout.")
    output.mkdir(parents=True, exist_ok=False)
    rows = sources.read_lock()
    for name, digest in sources.LICENCES.items():
        if sources.sha((sources.ROOT / "docs/licences" / name).read_bytes()) != digest:
            raise ValueError(f"Licence mismatch for {name}")
    if cache:
        index = sources.metadata(cache / "metadata.zip")
    else:
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / "metadata.zip"
            url = sources.ZENODO + "FSD50K.metadata.zip/content"
            archive.write_bytes(_retry(lambda: sources.request(url, 8_000_000)))
            index = sources.metadata(archive)

    def collect(library):
        entries = {}
        for slug, row in rows.items():
            p = row["provenance"]
            if p["library"] != library:
                continue
            graph = (sources.ROOT / slug / "sound.graph.json").read_bytes()
            credit = json.loads(graph)["meta"]["provenance"]
            if (sources.sha(graph) != row["graph_sha256"]
                    or credit != sources.provenance(row, credit["analysis"])):
                raise ValueError(f"Graph or provenance mismatch for {slug}")
            if cache:
                sources.check_credit(p, index)
                raw = (cache / slug.split("-")[0] / f"{slug}.wav").read_bytes()
                sources.verify_audio(p, raw)
            else:
                # One serial lane per provider. Only fetch the reviewed ZIP member or note.
                time.sleep(0.8 if library == "FSD50K" else 0.3)
                raw = _retry(lambda: sources.retrieve(row, index))
            wav, item = excerpt(raw, credit)
            (output / f"{item['sha256']}.wav").write_bytes(wav)
            entries[slug] = {**item, "graph_sha256": row["graph_sha256"]}
            if len(entries) % 50 == 0:
                print(f"{library} · {len(entries)} verified", flush=True)
        return entries

    with ThreadPoolExecutor(max_workers=2) as pool:
        manifest = {k: v for group in pool.map(collect, ["FSD50K", "VSCO 2 CE"])
                    for k, v in group.items()}
    if manifest.keys() != rows.keys():
        raise ValueError("Incomplete pack.")
    payload = (json.dumps(manifest, sort_keys=True, separators=(",", ":")) + "\n").encode()
    digest = sources.sha(payload)
    print(f"{len(rows)} excerpts · manifest SHA-256 {digest}")
    if LOCK.read_text().strip() != digest:
        raise ValueError("Review the new pack digest before publishing.")
    (output / "index.json").write_bytes(payload)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--cache", type=Path, help="offline metadata.zip and verified fsd/ and vsco/ WAVs")
    mode.add_argument("--fetch", action="store_true", help="retrieve the pinned CC0 files with curl")
    args = parser.parse_args()
    capture(args.output, args.cache)
