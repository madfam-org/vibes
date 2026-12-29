"""Loopback-only Impeccable Live adapter. Excluded from the release image."""

import os
import re
import sys
from pathlib import Path
from wsgiref.simple_server import make_server

import server


# Impeccable picks another port when its default is busy. Allow only the
# localhost origin in the picker tag on the page being served.
PICKER = re.compile(
    rb'<!-- impeccable-live-start -->\s*<script src="(http://localhost:[1-9][0-9]{0,4})/live\.js[?"]'
)
PAGES = {"localhost": "landing.html", "127.0.0.1": "index.html"}


def with_picker(app):
    if os.environ.get("VIBES_REVISION"):
        raise RuntimeError("Impeccable Live is only available in a local checkout.")

    def local(environ, start_response):
        host = environ.get("HTTP_HOST", "").partition(":")[0].lower()
        if (host not in PAGES or environ.get("REMOTE_ADDR") != "127.0.0.1"
                or environ.get("PATH_INFO") not in ("/", "/index.html")):
            return app(environ, start_response)

        def page_headers(status, headers, exc_info=None):
            if status == "200 OK":
                page = server.WEB / PAGES[host]
                try:
                    match = PICKER.search(page.read_bytes())
                except OSError:
                    # An editor may have replaced the page since it was served.
                    match = None
                if match:
                    helper = match[1].decode("ascii")
                    # The picker's panel and selection outlines use inline styles.
                    extra = (f"; script-src 'self' {helper}; connect-src 'self' {helper}"
                             "; style-src 'self' 'unsafe-inline'")
                    headers = [(k, v + extra if k == "Content-Security-Policy" else v)
                               for k, v in headers]
            return start_response(status, headers, exc_info)

        return app(environ, page_headers)

    return local


if __name__ == "__main__":
    commons, twin, port = sys.argv[1:]
    app = with_picker(server.create_app(Path(commons), Path(twin)))
    with make_server("127.0.0.1", int(port), app) as httpd:
        print(f"Local Live preview on port {httpd.server_port}", flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
