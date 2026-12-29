"""Read-only, same-origin browser lab for a local sound commons and instrument twin."""

from __future__ import annotations

import argparse
import json
import math
import os
import re
from functools import lru_cache
from http import HTTPStatus
from pathlib import Path
from socketserver import ThreadingMixIn
from urllib.parse import parse_qsl
from wsgiref.simple_server import WSGIServer, make_server

from hyperobject_graph import export_catalogue
from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import build_bank, catalog, response
from hyperobjects_sound.graph import SOUND_PACK

from excerpts import Excerpts, PREFIX

WEB = Path(__file__).resolve().parent / "web"
STATIC = {
    "/index.html": "text/html; charset=utf-8",
    "/favicon.svg": "image/svg+xml",
    "/robots.txt": "text/plain; charset=utf-8",
    "/llms.txt": "text/plain; charset=utf-8",
    "/app.js": "text/javascript; charset=utf-8",
    "/listen.js": "text/javascript; charset=utf-8",
    "/listen-worker.js": "text/javascript; charset=utf-8",
    "/spectral.js": "text/javascript; charset=utf-8",
    "/preview.js": "text/javascript; charset=utf-8",
    "/collection.js": "text/javascript; charset=utf-8",
    "/landing.css": "text/css; charset=utf-8",
    "/collection.css": "text/css; charset=utf-8",
    "/style.css": "text/css; charset=utf-8",
}
JSON = "application/json"


class BadQuery(ValueError):
    """A client-facing error. Errors from reading local files stay private."""


def _query(raw: str, *allowed: str) -> dict[str, str]:
    if len(raw) > 1024:
        raise BadQuery("Query too long.")
    try:
        pairs = parse_qsl(raw, strict_parsing=True, keep_blank_values=True, errors="strict")
    except ValueError:
        raise BadQuery("Expected a query of name=value pairs.") from None
    values = {}
    for key, value in pairs:
        if key not in allowed:
            raise BadQuery("Unexpected query parameter.")
        if key in values or not value.strip():
            raise BadQuery(f"Supply one value for {key}.")
        values[key] = value
    return values


def _number(params: dict, name: str) -> float:
    try:
        value = float(params[name])
        if math.isfinite(value):
            return value
    except (KeyError, ValueError):
        pass
    raise BadQuery(f"Supply a finite number for {name}.")


def _inspect(sources: dict[str, dict], raw: str) -> dict:
    params = _query(raw, "complex", "frequency_hz", "length_mm")
    source = sources.get(params.get("complex"))
    if source is None:
        raise BadQuery("Choose a complex from /api/v1/complexes.")
    hz = _number(params, "frequency_hz")
    length = _number(params, "length_mm") if "length_mm" in params else None
    try:
        return response(source, hz, length)
    except ValueError as exc:
        raise BadQuery(str(exc)) from exc


def _index_row(source: dict) -> dict:
    """Keep the search list small. Detail requests carry the full source and evidence."""
    meta = source["graph"].get("meta", {})
    summary = {"study": meta["study"]} if "study" in meta else {}
    provenance = meta.get("provenance")
    if isinstance(provenance, dict):
        summary["provenance"] = {key: provenance[key] for key in ("library", "creator", "licence")
                                 if key in provenance}
    return {
        "slug": source["slug"], "name": source["name"], "excitation": source["excitation"],
        "modes": [{"gain": mode["gain"]} for mode in source["modes"]],
        "graph": {"meta": summary},
    }


def _source_stamp(root: Path) -> tuple:
    """Watch both halves of every local cartridge without recompiling on each slider input."""
    folders = [root] if (root / "project.json").is_file() else sorted(
        child for child in root.iterdir()
        if child.is_dir() and not child.name.startswith(".") and child.name != "docs"
    )
    return tuple((folder.name, stat.st_ino, stat.st_mtime_ns, stat.st_size)
                 for folder in folders
                 for stat in (folder.lstat(), (folder / "project.json").lstat(),
                              (folder / "sound.graph.json").lstat()))


def create_app(root: Path, pack: Path | None = None, *, prepared: Path | None = None):
    """WSGI factory. Only the operator selects the local source directories."""
    root = Path(root)
    pack = Path(pack) if pack is not None else None
    revision = os.environ.get("VIBES_REVISION", "")
    released = bool(re.fullmatch(r"[0-9a-f]{40}", revision))
    prepared = Path(prepared) if released and prepared is not None else None
    bank_root = prepared / "bank" if prepared else root
    directory = os.environ.get("VIBES_EXCERPTS")
    excerpts = Excerpts(Path(directory), root) if directory else None

    # Release inputs are immutable. Keep local edits visible without a restart.
    @lru_cache(maxsize=8 if released else 0)
    def instrument(reference_hz: float):
        return build_bank(bank_root, pack, reference_hz=reference_hz)

    @lru_cache(maxsize=1)
    def read_sources(stamp):
        if prepared:
            snapshot = json.loads((prepared / "sources.json").read_bytes())
            if snapshot["revision"] != revision or not snapshot["sources"]:
                raise ValueError("Expected a catalogue prepared for this release.")
            rows = snapshot["sources"]
        else:
            rows = catalog(root)
        return {row["slug"]: row for row in rows}

    def sources():
        return read_sources(None if released else _source_stamp(root))

    @lru_cache(maxsize=2 if released else 0)
    def catalogue_bytes(compact: bool) -> bytes:
        rows = sources().values()
        bank = instrument(440.0) if pack is not None else None
        positions = {}
        if bank is not None:
            fields = ("target", "note", "length_mm", "node")
            for item in bank["complexes"]:
                for voice in item["voices"]:
                    key = canonical_json(voice["target"])
                    positions[key] = {k: voice[k] for k in fields if k in voice}
        return canonical_json({
            "complexes": [_index_row(row) for row in rows] if compact else list(rows),
            "nodes": "/api/v1/nodes", "geometry": bank["geometry"] if bank else None,
            "targets": list(positions.values()),
        }) + b"\n"

    if prepared:
        # Gunicorn preloads these immutable responses before forking its workers.
        catalogue_bytes(True)
        catalogue_bytes(False)

    def app(environ, start_response):
        method = environ.get("REQUEST_METHOD")
        path = environ.get("PATH_INFO", "/")
        raw = environ.get("QUERY_STRING", "")

        def send(status, content, mime=JSON, extra=(), cache="no-store, no-transform"):
            body = content if isinstance(content, bytes) else canonical_json(content) + b"\n"
            start_response(f"{status} {HTTPStatus(status).phrase}", [
                ("Content-Type", mime),
                ("Content-Length", str(len(body))),
                ("Cache-Control", cache),
                ("Content-Security-Policy", ("default-src 'self'; base-uri 'none'; "
                 "frame-ancestors 'none'; object-src 'none'; form-action 'none'")),
                ("Referrer-Policy", "no-referrer"),
                ("Permissions-Policy", "camera=(), microphone=(), geolocation=()"),
                ("Strict-Transport-Security", "max-age=31536000"),
                ("X-Robots-Tag", "noindex, nofollow"),
                ("X-Content-Type-Options", "nosniff"),
                ("Cross-Origin-Resource-Policy", "same-origin"),
                *extra,
            ])
            return [] if method == "HEAD" else [body]

        if method not in ("GET", "HEAD"):
            return send(405, {"error": "Use GET or HEAD."}, extra=[("Allow", "GET, HEAD")])
        if path == "/health":
            return send(200, {"status": "ok", **({"revision": revision} if released else {})})
        # Both public names terminate at this service. Probes use the workload IP.
        host = environ.get("HTTP_HOST", "").partition(":")[0].lower().rstrip(".")
        landing = host in ("vibes.madfam.io", "localhost")
        lab = host in ("vibes-lab.madfam.io", "127.0.0.1")
        if path != "/ready":
            if not (landing or lab):
                return send(421, {"error": "Unknown Vibes host."})
            if landing and (path.startswith("/api/") or path.endswith(".js") or path == "/collection.css"):
                return send(404, {"error": "Use the lab at https://vibes-lab.madfam.io/"})
            if lab and path == "/landing.css":
                return send(404, {"error": "Not found."})
        try:
            if path == PREFIX:
                params = _query(raw, "slug")
                if "slug" not in params:
                    raise BadQuery("Supply the graph slug.")
                slug = params["slug"]
                if not excerpts or slug not in excerpts.items:
                    return send(404, {"error": "No original excerpt for this graph."})
                return send(200, excerpts.describe(slug, sources()[slug]))
            if path.startswith(PREFIX + "/"):
                _query(raw)
                match = re.fullmatch(r"([0-9a-f]{64})\.wav", path[len(PREFIX) + 1:])
                slug = excerpts.by_id.get(match[1]) if excerpts and match else None
                if not slug:
                    return send(404, {"error": "Unknown excerpt."})
                return send(200, excerpts.audio(slug), "audio/wav", [
                    ("Link", f'<{PREFIX}?slug={slug}>; rel="describedby"'),
                    ("Content-Disposition", f'inline; filename="{slug}.wav"'),
                ], cache="public, max-age=31536000, immutable, no-transform")
            if path == "/api/v1/nodes":
                _query(raw)
                return send(200, export_catalogue(SOUND_PACK))
            if path == "/api/v1/response":
                return send(200, _inspect(sources(), raw))
            if path == "/api/v1/bank":
                params = _query(raw, "reference_hz")
                hz = _number(params, "reference_hz") if params else 440.0
                if not 400 <= hz <= 480:
                    raise BadQuery("reference_hz must be between 400 and 480.")
                if pack is None:
                    return send(503, {"error": "No instrument twin is configured."})
                bank = instrument(hz)
                return send(200, bank, extra=[
                    ("Content-Disposition", 'attachment; filename="instrument.sound.json"'),
                ])
            if path == "/ready":
                _query(raw)
                if pack is not None:
                    instrument(440.0)
                else:
                    sources()
                return send(200, {"status": "ready"})
            if path == "/api/v1/complexes":
                params = _query(raw, "view", "slug")
                if "view" in params and params != {"view": "index"}:
                    raise BadQuery("Use view=index or slug=<name> separately.")
                if "slug" in params:
                    source = sources().get(params["slug"])
                    if source is None:
                        return send(404, {"error": "Unknown sound complex."})
                    return send(200, source)
                count = len(excerpts.items) if excerpts else 0
                return send(200, catalogue_bytes("view" in params),
                            extra=[("X-Vibes-Excerpts", str(count))])
        except BadQuery as exc:
            return send(400, {"error": str(exc)})
        except (OSError, ValueError, OverflowError, RecursionError):
            return send(503, {"error": "The sound commons or instrument twin is unavailable."})

        if path == "/":
            path = "/index.html"
        mime = STATIC.get(path)
        if re.fullmatch(r"/[a-zA-Z0-9][a-zA-Z0-9_.-]*\.woff2", path):
            mime = "font/woff2"
        if mime:
            file = WEB / ("landing.html" if landing and path == "/index.html" else path[1:])
            try:
                if not WEB.is_symlink() and not file.is_symlink() and file.is_file():
                    return send(200, file.read_bytes(), mime)
            except OSError:
                return send(503, {"error": "Web asset unavailable."})
        return send(404, {"error": "Not found."})

    return app


class _LocalServer(ThreadingMixIn, WSGIServer):
    # Browsers may open a connection before sending an HTTP request. An idle
    # connection must not block a WAV download on a second connection.
    daemon_threads = True


def local_server(port: int, app):
    return make_server("127.0.0.1", port, app, server_class=_LocalServer)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commons", type=Path, required=True)
    parser.add_argument("--twin", type=Path, help="omit for an independent frequency lab")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    with local_server(args.port, create_app(args.commons, args.twin)) as server:
        print(f"Listening on http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
