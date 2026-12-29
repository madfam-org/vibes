"""Exercise the local picker policy without starting the Impeccable helper."""

import json
import os
from http.client import HTTPConnection
from pathlib import Path
from socket import create_connection
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import Mock, patch

import dev_live
import server


ROOT = Path(__file__).resolve().parent


def policy(app, host="localhost", path="/", remote="127.0.0.1", method="GET"):
    start = Mock()
    app({"HTTP_HOST": host + ":8080", "PATH_INFO": path, "REMOTE_ADDR": remote,
         "REQUEST_METHOD": method}, start)
    status, headers = start.call_args.args[:2]
    assert status.startswith("200 "), status
    return dict(headers)["Content-Security-Policy"]


class PickerTest(unittest.TestCase):
    def setUp(self):
        self.base = server.create_app(ROOT / "projects")
        self.normal = policy(self.base)

    def test_idle_browser_connection_does_not_block_the_next_request(self):
        with server.local_server(0, self.base) as httpd:
            self.assertEqual(httpd.server_address[0], "127.0.0.1")
            thread = Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.02})
            thread.start()
            try:
                with create_connection(httpd.server_address, timeout=3):
                    client = HTTPConnection(*httpd.server_address, timeout=3)
                    try:
                        client.request("GET", "/health")
                        self.assertEqual(json.load(client.getresponse())["status"], "ok")
                    finally:
                        client.close()
            finally:
                httpd.shutdown()
                thread.join()

    def test_picker_config_targets_both_pages(self):
        config = json.loads((ROOT / ".impeccable/live/config.json").read_bytes())
        self.assertEqual(set(config["files"]), {"web/landing.html", "web/index.html"})
        for filename in config["files"]:
            self.assertEqual((ROOT / filename).read_text().count(config["insertBefore"]), 1)

    @patch.dict(os.environ, {"VIBES_REVISION": "a" * 40})
    def test_release_refuses_picker(self):
        with self.assertRaises(RuntimeError):
            dev_live.with_picker(self.base)

    @patch.dict(os.environ, {"VIBES_REVISION": ""})
    def test_only_tagged_loopback_pages_get_their_own_helper(self):
        live = dev_live.with_picker(self.base)
        with TemporaryDirectory() as tmp, patch.object(server, "WEB", Path(tmp)):
            for name, port in (("landing.html", 8400), ("index.html", 8401)):
                (Path(tmp) / name).write_text(
                    f'<!-- impeccable-live-start -->\n<script src="http://localhost:{port}/live.js"></script>\n'
                    '<!-- impeccable-live-end -->'
                )
            for host, port in (("localhost", 8400), ("127.0.0.1", 8401)):
                origin = f"http://localhost:{port}"
                expected = (self.normal + f"; script-src 'self' {origin}; connect-src 'self' {origin}"
                            "; style-src 'self' 'unsafe-inline'")
                self.assertEqual(policy(live, host), expected)
                self.assertEqual(policy(live, host, "/index.html", method="HEAD"), expected)
                self.assertEqual(policy(self.base, host), self.normal)
                self.assertEqual(policy(live, host, remote="192.0.2.1"), self.normal)
            for public in ("vibes.madfam.io", "vibes-lab.madfam.io"):
                self.assertEqual(policy(live, public), self.normal)
            self.assertEqual(policy(live, "127.0.0.1", "/api/v1/nodes"), self.normal)
            (Path(tmp) / "landing.html").write_text("<body>Picker removed</body>")
            self.assertEqual(policy(live), self.normal)
            self.assertNotIn("localhost", self.normal)
            self.assertNotIn("unsafe-inline", self.normal)
