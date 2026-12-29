"""Exercise the image's Gunicorn settings with a slow local catalogue reader."""

import http.client
import json
import socket
import subprocess
import sys
import time
from contextlib import closing
from pathlib import Path

from library import FullCatalogue

HOST = "vibes-lab.madfam.io"


def check(port, timeout):
    with closing(http.client.HTTPConnection("127.0.0.1", port, timeout=15)) as client:
        client.request("GET", "/api/v1/complexes", headers={"Host": HOST})
        response = client.getresponse()
        length = int(response.getheader("Content-Length"))
        prefix = FullCatalogue.prefix
        if response.status != 200 or response.read(len(prefix)) != prefix:
            raise RuntimeError("Expected the full catalogue.")

        # Leave this transfer open beyond the worker heartbeat deadline. With
        # one worker, a second connection must still be able to read the index.
        time.sleep(timeout + 2)
        with closing(http.client.HTTPConnection("127.0.0.1", port, timeout=5)) as lab:
            lab.request("GET", "/api/v1/complexes?view=index", headers={"Host": HOST})
            index = lab.getresponse()
            if index.status != 200 or not json.load(index)["complexes"]:
                raise RuntimeError("The index was unavailable during a bulk download.")
        received = len(prefix)
        while block := response.read(256 * 1024):
            received += len(block)
        if received != length:
            raise RuntimeError(f"Catalogue stopped at {received} of {length} bytes.")
        print(f"Read the index during a paused catalogue transfer, then received all {length} bytes.")


def main():
    # Run the same worker class, thread count and WSGI factory as the image.
    # Limit this test to a single worker and shorten the heartbeat interval.
    dockerfile = Path("Dockerfile").read_text(encoding="utf-8")
    command, = [json.loads(line[4:]) for line in dockerfile.splitlines() if line.startswith("CMD ")]
    options = [arg for arg in command[1:-1] if not arg.startswith(("--bind=", "--workers=", "--timeout="))]
    if "--no-control-socket" not in options:
        raise RuntimeError("The production image must start without writing a control socket in the home directory.")
    timeout = 4
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        fd = listener.fileno()
        args = [sys.executable, "-m", "gunicorn", *options, f"--bind=fd://{fd}",
                "--workers=1", f"--timeout={timeout}", command[-1]]
        with subprocess.Popen(args, pass_fds=(fd,)) as process:
            try:
                check(listener.getsockname()[1], timeout)
            finally:
                process.terminate()


if __name__ == "__main__":
    main()
