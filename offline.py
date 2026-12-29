"""Build a self-contained graph player. Only the browser adds a selected graph."""

import base64
import hashlib
import html
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"


def b64(data):
    return base64.b64encode(data).decode("ascii")


@lru_cache(maxsize=1)
def template():
    """The source stays readable in the download. No decoder, media or remote assets."""
    script = "\n".join((WEB / name).read_text() for name in ("dsp.js", "native.js", "preview.js", "player.js"))
    if "</script" in script.lower():
        raise ValueError("Unexpected script terminator.")
    notices = "\n\n".join((ROOT / name).read_text() for name in (
        "NOTICE", "LICENSE", "projects/LICENSE", "notices/amarante-OFL.txt", "notices/figtree-OFL.txt",
    ))
    page = (WEB / "player.html").read_text()
    for family, name in (("amarante", "amarante-400-latin"), ("figtree", "figtree-latin")):
        page = page.replace(f"@@{family}@@", b64((WEB / f"{name}.woff2").read_bytes()))
    page = (page.replace("@@digest@@", b64(hashlib.sha256(script.encode()).digest()))
            .replace("@@script@@", script).replace("@@notices@@", html.escape(notices)))
    if "@@" in page or page.count('id="documents">[]</script>') != 1:
        raise ValueError("Incomplete offline player template.")
    return page.encode()
