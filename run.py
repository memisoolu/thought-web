#!/usr/bin/env python3
"""Entry point for running thought-web locally on macOS or Windows."""

from __future__ import annotations

import argparse
import threading
import webbrowser
from pathlib import Path

from src.application import ThoughtWebApplicationService
from src.infrastructure import (
    AiSettingsRepository,
    DeadlineWatcher,
    LocalJsonThoughtWebRepository,
    create_notifier,
    create_seed_thought_web,
)
from src.presentation import run_server

DEFAULT_DATA_FILE = Path(__file__).parent / "data" / "thoughts.json"


def main() -> None:
    parser = argparse.ArgumentParser(description="Run thought-web locally.")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind to")
    parser.add_argument("--port", type=int, default=8765, help="Port to listen on")
    parser.add_argument(
        "--data",
        default=str(DEFAULT_DATA_FILE),
        help="Path to local JSON storage file",
    )
    parser.add_argument(
        "--no-open",
        action="store_true",
        help="Do not automatically open the browser",
    )
    args = parser.parse_args()

    data_path = Path(args.data)
    repo = LocalJsonThoughtWebRepository(data_path)
    ai_settings_repo = AiSettingsRepository(data_path.parent / "ai_settings.json")
    service = ThoughtWebApplicationService(repo, seed_factory=create_seed_thought_web)

    watcher = DeadlineWatcher(service, create_notifier(), interval_seconds=60.0)
    watcher.start()

    if not args.no_open:
        url = f"http://{args.host}:{args.port}"
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        run_server(service, host=args.host, port=args.port, ai_settings_repo=ai_settings_repo)
    finally:
        watcher.stop()


if __name__ == "__main__":
    main()
