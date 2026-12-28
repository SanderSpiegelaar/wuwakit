"""Run WEB-29 with a fresh loopback-only Convex backend and production Next.js.

After just verify-wasm, set CONVEX_BACKEND to an official convex-local-backend
binary supporting keygen and run python3 scripts/planner-acceptance.py.
Playwright arguments such as --repeat-each=2 are forwarded.
"""

import os
import secrets
import shutil
import signal
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps/web"
APP = "http://127.0.0.1:13320"
API = "http://127.0.0.1:13321"
SITE = "http://127.0.0.1:13322"


@contextmanager
def serve(command, cwd, env, log, url=None):
    with log.open("wb") as output:
        server = subprocess.Popen(command, cwd=cwd, env=env, stdout=output,
                                  stderr=subprocess.STDOUT)
        try:
            if url is None:
                yield
                return
            for _ in range(150):
                if server.poll() is not None:
                    raise RuntimeError(f"{command[0]} exited during startup")
                try:
                    with urlopen(url, timeout=1):
                        break
                except OSError:
                    time.sleep(0.2)
            else:
                raise RuntimeError(f"{url} did not start")
            yield
        finally:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


@contextmanager
def local_convex(binary, state, ingest):
    # The CLI's dev launcher discards backend stderr and does not pass --interface.
    instance = ["--instance-name", "planner", "--instance-secret", secrets.token_hex(32)]
    env = {
        "HOME": str(state),
        "PATH": os.environ["PATH"],
        "DISABLE_BEACON": "1",
        # Cold Better Auth component queries can exceed one second on shared CI.
        "DATABASE_UDF_USER_TIMEOUT_SECONDS": "10",
    }
    admin = subprocess.check_output([binary, "keygen", "admin-key", *instance],
                                    cwd=state, env=env, text=True).strip()
    command = [binary, *instance, "--interface", "127.0.0.1", "--port", "13321",
               "--site-proxy-port", "13322", "--disable-beacon"]
    with serve(command, state, env, state / "convex.log", API + "/version"):
        # Keep the CLI away from any developer deployment selection and credentials.
        shutil.copytree(ROOT / "convex", state / "convex")
        shutil.copy(ROOT / "package.json", state)
        for directory in ("packages", "node_modules"):
            (state / directory).symlink_to(ROOT / directory, target_is_directory=True)
        cli = ["node", "node_modules/convex/bin/main.js"]
        local = dict(env, CONVEX_SELF_HOSTED_URL=API, CONVEX_SELF_HOSTED_ADMIN_KEY=admin)
        settings = (f"SITE_URL={APP}\nBROWSER_TESTS=1\nINGEST_API_SECRET={ingest}\n"
                    f"BETTER_AUTH_SECRET={secrets.token_hex(32)}\n")
        subprocess.run([*cli, "env", "set"], cwd=state, env=local, input=settings,
                       text=True, check=True)
        subprocess.run([*cli, "dev", "--once", "--typecheck", "disable", "--codegen",
                        "disable"], cwd=state, env=local, check=True)
        with serve([*cli, "logs", "--history", "--jsonl"], state, local,
                   state / "functions.log"):
            yield


def main():
    binary = shutil.which(os.environ.get("CONVEX_BACKEND", "convex-local-backend"))
    if not binary:
        sys.exit("Set CONVEX_BACKEND to the official convex-local-backend binary.")
    env = dict(os.environ, NEXT_PUBLIC_CONVEX_URL=API, NEXT_PUBLIC_CONVEX_SITE_URL=SITE,
               NEXT_PUBLIC_DESKTOP_PAIRING="1", NEXT_TELEMETRY_DISABLED="1")
    subprocess.run(["bun", "run", "build"], cwd=WEB, env=env, check=True)
    ingest = secrets.token_hex(32)
    with TemporaryDirectory(prefix="planner-") as directory:
        state = Path(directory)
        with local_convex(binary, state, ingest), serve(
            ["node_modules/.bin/next", "start", "-H", "127.0.0.1", "-p", "13320"],
            WEB, env, state / "next.log", APP
        ):
            subprocess.run(["node_modules/.bin/playwright", "test", "--workers=1",
                            *sys.argv[1:]], cwd=WEB, check=True,
                           env=dict(env, PLANNER_LOG_DIR=directory, PLANNER_INGEST=ingest))


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    main()
