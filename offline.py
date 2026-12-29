"""Build a self-contained HTML player from one or more local sound graphs."""

import argparse
import base64
import hashlib
import html
import json
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"


def b64(data):
    return base64.b64encode(data).decode("ascii")


def font_notices():
    """Group the two copyright statements only while the full licences match."""
    a, b = ((ROOT / "notices" / f"{family}-OFL.txt").read_text() for family in ("amarante", "figtree"))
    first, _, terms = a.partition("\n")
    second, _, other = b.partition("\n")
    if terms and terms == other:
        return "\n".join((first, second, terms))
    return a + "\n\n" + b


@lru_cache(maxsize=1)
def template():
    """The source stays readable in the download. No decoder, media or remote assets."""
    script = "\n".join((WEB / name).read_text() for name in (
        "dsp.js", "native.js", "preview.js", "graph-files.js", "frames.js", "player.js",
    ))
    if "</script" in script.lower():
        raise ValueError("Unexpected script terminator.")
    notices = [(ROOT / name).read_text() for name in ("NOTICE", "LICENSE", "projects/LICENSE")]
    notices.append(font_notices())
    page = (WEB / "player.html").read_text().replace("@@frameStyle@@", (WEB / "frames.css").read_text())
    for family, name in (("amarante", "amarante-400-latin"), ("figtree", "figtree-latin")):
        page = page.replace(f"@@{family}@@", b64((WEB / f"{name}.woff2").read_bytes()))
    page = (page.replace("@@digest@@", b64(hashlib.sha256(script.encode()).digest()))
            .replace("@@script@@", script)
            .replace("@@notices@@", html.escape("\n\n".join(notices), quote=False)))
    if "@@" in page or page.count('id="documents">[]</script>') != 1:
        raise ValueError("Incomplete offline player template.")
    return page.encode()


def player(paths):
    """Embed data outside the signed script, retaining the input order and credits."""
    from hyperobjects_sound import compile_graph, read_complex
    from hyperobjects_sound.twin import read_object

    items = []
    for path in paths:
        if path.name == "project.json":
            row = read_complex(path)
            items.append(dict(name=row["name"]["en"], slug=row["slug"],
                              version=row["version"], graph=row["graph"]))
        else:
            if not path.is_file() or path.stat().st_size > 2*1024*1024:
                raise ValueError(f"Choose a graph JSON file up to 2 MB: {path}")
            graph = read_object(path.read_bytes())
            compile_graph(graph)
            name = path.parent.name if path.name == "sound.graph.json" else path.stem.removesuffix(".graph")
            items.append(dict(name=name or "Sound", slug=name or "sound", graph=graph))
    if not items:
        raise ValueError("Choose at least one graph.")
    data = json.dumps(items, separators=(",", ":"), allow_nan=False, ensure_ascii=False)
    return template().replace(b'id="documents">[]</script>',
                              b'id="documents">'+data.replace("<", "\\u003c").encode()+b"</script>")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("graphs", nargs="+", type=Path, help="project.json or graph JSON files")
    parser.add_argument("--out", required=True, type=Path, help="new HTML file")
    args = parser.parse_args()
    try:
        data = player(args.graphs)
        with args.out.open("xb") as stream:
            stream.write(data)
    except (OSError, ValueError) as error:
        parser.error(str(error))
