"""Windows desktop wrapper: double-click to open thought-web in its own window.

Mirrors ThoughtWebApp.swift: starts the local backend if it is not running yet,
shows it in a chromeless Edge/Chrome window, and stops the backend it started
when that window is closed.
"""

from __future__ import annotations

import ctypes
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

PROJECT_DIR = Path(os.environ.get("THOUGHT_WEB_DIR") or Path(__file__).parent.parent)
DATA_DIR = PROJECT_DIR / "data"
PORT = 8765
BASE_URL = f"http://127.0.0.1:{PORT}"


def is_server_healthy() -> bool:
    try:
        with urllib.request.urlopen(f"{BASE_URL}/api/web", timeout=0.5) as resp:
            return resp.status == 200
    except OSError:
        return False


def start_backend() -> subprocess.Popen[bytes]:
    with (DATA_DIR / "server.log").open("ab") as log:
        return subprocess.Popen(
            [sys.executable, str(PROJECT_DIR / "run.py"), "--port", str(PORT), "--no-open"],
            cwd=PROJECT_DIR,
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=log,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )


def wait_until_healthy(backend: subprocess.Popen[bytes], timeout: float = 10.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline and backend.poll() is None:
        if is_server_healthy():
            return True
        time.sleep(0.1)
    return False


def find_browser() -> Path | None:
    for variable in ("ProgramFiles(x86)", "ProgramFiles", "LocalAppData"):
        root = os.environ.get(variable)
        if not root:
            continue
        for relative in (
            "Microsoft/Edge/Application/msedge.exe",
            "Google/Chrome/Application/chrome.exe",
        ):
            candidate = Path(root) / relative
            if candidate.is_file():
                return candidate
    return None


def show_error(message: str) -> None:
    ctypes.windll.user32.MessageBoxW(None, message, "thought-web", 0x10)


def main() -> None:
    browser = find_browser()
    if browser is None:
        show_error("Microsoft Edge or Google Chrome is required.\nYou can also run: py run.py")
        return

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    backend = None if is_server_healthy() else start_backend()
    try:
        if backend is not None and not wait_until_healthy(backend):
            show_error(f"The backend did not start. See {DATA_DIR / 'server.log'}")
            return
        # A dedicated profile keeps the browser process alive exactly as long as
        # this window. Guest mode matters: with a regular new profile Edge signs in
        # to the user's Microsoft account and starts syncing their browsing data.
        subprocess.run(
            [
                str(browser),
                "--guest",
                f"--app={BASE_URL}",
                f"--user-data-dir={DATA_DIR / 'desktop-profile'}",
                "--window-size=1320,840",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-sync",
                "--disable-features=Translate,msImplicitSignin",
            ],
            check=False,
        )
    finally:
        if backend is not None:
            backend.terminate()
            backend.wait()


if __name__ == "__main__":
    main()
