"""Run CI on disposable copies of committed HEAD. Invoke via just verify-ci."""
import argparse
import os
import re
import signal
import subprocess as sp
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

IMAGE = """\
FROM ubuntu:24.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y \
    build-essential libssl-dev curl git ca-certificates pkg-config libfontconfig-dev \
    libwayland-dev libx11-xcb-dev libxkbcommon-x11-dev
ENV PATH="/root/.cargo/bin:${PATH}"
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --default-toolchain none
RUN curl -fsSL https://github.com/casey/just/releases/download/1.60.0/just-1.60.0-aarch64-unknown-linux-musl.tar.gz | tar xz -C /usr/local/bin just
RUN curl -fsSL https://github.com/nextest-rs/nextest/releases/download/cargo-nextest-0.9.154/cargo-nextest-0.9.154-aarch64-unknown-linux-gnu.tar.gz | tar xz -C /usr/local/bin cargo-nextest
WORKDIR /src
COPY rust-toolchain.toml .
RUN cargo --version
"""

parser = argparse.ArgumentParser()
parser.add_argument("--linux", action="store_true", help="add Ubuntu Docker checks")
args = parser.parse_args([arg for arg in sys.argv[1:] if arg])
# Three lanes use every core. Let foreground work go first.
os.nice(10)
logs = Path(tempfile.mkdtemp(prefix="wuwakit-ci-"))
cache = Path.home() / "Library/Caches/wuwakit-ci"
cache.mkdir(parents=True, exist_ok=True)
# Use rust-toolchain.toml even when mise exports a different compiler.
os.environ.pop("RUSTUP_TOOLCHAIN", None)
os.environ.pop("GIT_LFS_SKIP_SMUDGE", None)
cargo_home = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
os.environ["PATH"] = f"{cargo_home}/bin:{os.environ['PATH']}"
os.environ.update(CARGO_PROFILE_DEV_DEBUG="0", CARGO_TARGET_DIR=str(cache / "macos-target"))
stop = threading.Event()
signal.signal(signal.SIGINT, lambda *_: stop.set())
signal.signal(signal.SIGTERM, lambda *_: stop.set())
failed = []
passed = set()


def check(name, cwd, *commands, data=None):
    start = time.monotonic()
    path = logs / f"{name}.log"
    with path.open("w") as log:
        try:
            for cmd in commands:
                if stop.is_set():
                    return False
                with sp.Popen(cmd, cwd=cwd, stdout=log, stderr=sp.STDOUT,
                              stdin=sp.PIPE, start_new_session=True) as proc:
                    if data:
                        proc.stdin.write(data.encode())
                    proc.stdin.close()
                    while proc.poll() is None:
                        if stop.wait(0.2):
                            os.killpg(proc.pid, signal.SIGTERM)
                            try:
                                proc.wait(timeout=5)
                            except sp.TimeoutExpired:
                                os.killpg(proc.pid, signal.SIGKILL)
                            return False
                    if proc.returncode:
                        break
            ok = proc.returncode == 0
        except OSError as error:
            print(error, file=log)
            ok = False
    result = f"{name} {'PASS' if ok else 'FAIL'} {time.monotonic() - start:.1f}s"
    if ok:
        passed.add(name)
    else:
        failed.append(name)
        result += f"  {path}\n" + "\n".join(path.read_text(errors="replace").splitlines()[-20:])
    print(result, flush=True)
    return ok


def ports():
    for port in (3000, 24678, 13000, 18787):
        if sp.run(["lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN"], check=False, stdout=sp.DEVNULL).returncode == 0:
            print(f"verify-e2e FAIL 0s  port {port} is already in use", flush=True)
            failed.append("verify-e2e")
            return False
    return True


def web(src):
    if not check("install", src, ["bun", "install", "--frozen-lockfile"]):
        return
    if not check("verify-schema", src, ["just", "verify-schema"]):
        return
    if check("verify-web", src, ["just", "verify-web"]) and ports():
        check("verify-e2e", src, ["bun", "run", "--cwd", "apps/web", "playwright",
                                  "install", "chromium", "--only-shell"],
              ["bun", "run", "--cwd", "apps/web", "e2e"])


prepare = "cargo run --locked -p wuwakit-vision --example prepare_ocr"


def rust(src):
    check("verify-rust", src, ["just", "verify-rust"])
    model = ["env", f"OCR_MODEL={cache}/en-pp-ocrv5.onnx"]
    check("verify-vision", src, model + prepare.split(), model + ["just", "verify-vision"])
    check("verify-win-compile", src, ["just", "verify-win-compile"])


def linux(src):
    if not check("linux-image", src, ["docker", "build", "-t", "wuwakit-ci", "-f", "-", "."], data=IMAGE):
        return
    # OrbStack overlayfs reports zero-length directories, bypassing the unreadable log test.
    run = ["docker", "run", "--rm", "--init", "--tmpfs", "/tmp", "-v", f"{src}:/src",
           "-v", "wuwakit-ci-registry:/root/.cargo/registry", "-v", "wuwakit-ci-target:/src/target",
           "-e", "CARGO_PROFILE_DEV_DEBUG", "-e", "OCR_SHA256", "wuwakit-ci"]
    check("linux-rust", src, run + ["just", "verify-rust"])
    run += ["env", "OCR_MODEL=/src/target/en-pp-ocrv5.onnx"]
    check("linux-vision", src, run + prepare.split(), run + ["just", "verify-vision"])


def main():
    if sp.check_output(["git", "status", "--porcelain", "--untracked-files=normal"]):
        raise SystemExit("FAIL: commit changes first. Only committed HEAD would be tested.")
    workflow = Path(".github/workflows/ci.yml").read_text()
    recipes = set(re.findall(r"(?m)^\s*(?:- run:\s*)?just ([\w-]+)", workflow))
    missing = recipes - {"verify-rust", "verify-vision", "verify-schema", "verify-web", "verify-e2e"}
    if missing:
        raise SystemExit(f"FAIL: missing CI recipes {sorted(missing)}")
    os.environ.pop("OCR_MODEL", None)
    os.environ["OCR_SHA256"] = re.search(r"OCR_SHA256: ([a-f0-9]{64})", workflow)[1]
    if not ports():
        return
    lanes = [web, rust]
    if args.linux:
        if not check("docker", ".", ["docker", "info"]):
            print("Linux NOT checked. Start Docker or omit --linux.")
            return
        lanes.append(linux)
    head = sp.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    common = sp.check_output(["git", "rev-parse", "--git-common-dir"], text=True).strip()
    with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor() as pool:
        jobs = []
        for lane in lanes:
            src = Path(tmp) / lane.__name__
            if not check(f"checkout-{lane.__name__}", ".", [
                    "git", "clone", "--shared", "--no-checkout", "-c",
                    f"lfs.storage={Path(common).resolve()}/lfs", ".", str(src)],
                    ["git", "-C", str(src), "checkout", "--detach", head]):
                break
            jobs.append(pool.submit(lane, src))
        for job in jobs:
            job.result()


started = time.monotonic()
try:
    main()
finally:
    skipped = "Windows tests"
    if not {"linux-rust", "linux-vision"} <= passed:
        skipped += ", Linux"
    if "verify-win-compile" not in passed:
        skipped += ", Windows cross-compile"
    print(f"Total {time.monotonic() - started:.1f}s | NOT checked locally: {skipped}")
raise SystemExit(130 if stop.is_set() else int(bool(failed)))
