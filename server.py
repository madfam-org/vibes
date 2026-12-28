"""Read-only, same-origin browser lab for a local sound commons and instrument twin."""

from __future__ import annotations

import argparse
import math
import os
import re
from functools import lru_cache
from http import HTTPStatus
from pathlib import Path
from urllib.parse import parse_qsl
from wsgiref.simple_server import make_server

from hyperobject_graph import export_catalogue
from hyperobjects_schemas.generator_output import canonical_json
from hyperobjects_sound import build_bank, catalog, response
from hyperobjects_sound.graph import SOUND_PACK

WEB = Path(__file__).resolve().parent / "web"
STATIC = {
    "/index.html": "text/html; charset=utf-8",
    "/favicon.svg": "image/svg+xml",
    "/robots.txt": "text/plain; charset=utf-8",
    "/llms.txt": "text/plain; charset=utf-8",
    "/app.js": "text/javascript; charset=utf-8",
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


def _inspect(root: Path, raw: str) -> dict:
    params = _query(raw, "complex", "frequency_hz", "length_mm")
    source = next((s for s in catalog(root) if s["slug"] == params.get("complex")), None)
    if source is None:
        raise BadQuery("Choose a complex from /api/v1/complexes.")
    hz = _number(params, "frequency_hz")
    length = _number(params, "length_mm") if "length_mm" in params else None
    try:
        return response(source, hz, length)
    except ValueError as exc:
        raise BadQuery(str(exc)) from exc


def create_app(root: Path, pack: Path | None = None):
    """WSGI factory. Only the operator selects the local source directories."""
    root = Path(root)
    pack = Path(pack) if pack is not None else None
    revision = os.environ.get("VIBES_REVISION", "")
    released = bool(re.fullmatch(r"[0-9a-f]{40}", revision))

    # Release inputs are immutable. Keep local edits visible without a restart.
    @lru_cache(maxsize=8 if released else 0)
    def instrument(reference_hz=440):
        return build_bank(root, pack, reference_hz=reference_hz)

    def app(environ, start_response):
        method = environ.get("REQUEST_METHOD")
        path = environ.get("PATH_INFO", "/")
        raw = environ.get("QUERY_STRING", "")

        def send(status, content, mime=JSON, extra=()):
            body = canonical_json(content) + b"\n" if mime == JSON else content
            start_response(f"{status} {HTTPStatus(status).phrase}", [
                ("Content-Type", mime),
                ("Content-Length", str(len(body))),
                ("Cache-Control", "no-store, no-transform"),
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
        try:
            if path == "/api/v1/nodes":
                _query(raw)
                return send(200, export_catalogue(SOUND_PACK))
            if path == "/api/v1/response":
                return send(200, _inspect(root, raw))
            if path == "/api/v1/bank":
                params = _query(raw, "reference_hz")
                hz = _number(params, "reference_hz") if params else 440
                if not 400 <= hz <= 480:
                    raise BadQuery("reference_hz must be between 400 and 480.")
                if pack is None:
                    return send(503, {"error": "No instrument twin is configured."})
                bank = instrument(hz)
                return send(200, bank, extra=[
                    ("Content-Disposition", 'attachment; filename="instrument.sound.json"'),
                ])
            if path in ("/ready", "/api/v1/complexes"):
                _query(raw)
                bank = instrument() if pack is not None else None
                if path == "/ready":
                    if bank is None:
                        catalog(root)
                    return send(200, {"status": "ready"})
                positions = {}
                if bank is not None:
                    fields = ("target", "note", "length_mm", "node")
                    for item in bank["complexes"]:
                        for voice in item["voices"]:
                            key = canonical_json(voice["target"])
                            positions[key] = {k: voice[k] for k in fields if k in voice}
                return send(200, {"complexes": catalog(root), "nodes": "/api/v1/nodes",
                                  "geometry": bank["geometry"] if bank else None,
                                  "targets": list(positions.values())})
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
            file = WEB / path[1:]
            try:
                if not WEB.is_symlink() and not file.is_symlink() and file.is_file():
                    return send(200, file.read_bytes(), mime)
            except OSError:
                return send(503, {"error": "Web asset unavailable."})
        return send(404, {"error": "Not found."})

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commons", type=Path, required=True)
    parser.add_argument("--twin", type=Path, help="omit for an independent frequency lab")
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    with make_server("127.0.0.1", args.port, create_app(args.commons, args.twin)) as server:
        print(f"Listening on http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
