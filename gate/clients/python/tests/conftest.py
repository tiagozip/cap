import os
import socket
import subprocess
import time

import pytest

GATE_PORT = 18921
CLI = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../src/cli.js"))
BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


@pytest.fixture(scope="session")
def gate_url():
    env = {**os.environ, "CAP_GATE_SECRET": "test-secret-0123456789abcdef0123456789", "BIND": f"127.0.0.1:{GATE_PORT}", "TARGET": "http://127.0.0.1:9", "CAP_POLICY": os.path.abspath(os.path.join(os.path.dirname(__file__), "../../test-policy.yaml"))}
    proc = subprocess.Popen(["bun", CLI], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.time() + 15
    while time.time() < deadline:
        try:
            socket.create_connection(("127.0.0.1", GATE_PORT), 0.2).close()
            break
        except OSError:
            time.sleep(0.1)
    else:
        proc.kill()
        pytest.fail("gate did not start")
    yield f"http://127.0.0.1:{GATE_PORT}"
    proc.kill()
    proc.wait()
