"""OS notification adapters (macOS, Windows) and background deadline watcher."""

from __future__ import annotations

import os
import subprocess
import sys
import threading

from src.application import Notifier, ThoughtWebApplicationService


def _escape_applescript(text: str) -> str:
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ")


class MacOsNotifier:
    """Delivers native macOS Notification Center alerts via osascript."""

    def send(self, *, title: str, subtitle: str, body: str) -> None:
        script = (
            f'display notification "{_escape_applescript(body)}" '
            f'with title "{_escape_applescript(title)}" '
            f'subtitle "{_escape_applescript(subtitle)}" '
            f'sound name "Glass"'
        )
        subprocess.run(
            ["osascript", "-e", script],
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5,
        )


# Values arrive through environment variables, never through the script text, so
# thought titles cannot be interpreted as PowerShell code.
_WINDOWS_TOAST_SCRIPT = r"""
$ErrorActionPreference = 'Stop'
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.UI.Notifications.ToastTemplateType, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent(
    [Windows.UI.Notifications.ToastTemplateType]::ToastText04)
$lines = $xml.GetElementsByTagName('text')
$values = @($env:THOUGHT_WEB_TOAST_TITLE, $env:THOUGHT_WEB_TOAST_SUBTITLE, $env:THOUGHT_WEB_TOAST_BODY)
for ($i = 0; $i -lt 3; $i++) {
    $null = $lines.Item($i).AppendChild($xml.CreateTextNode([string]$values[$i]))
}
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
"""


class WindowsNotifier:
    """Delivers native Windows toast notifications via Windows PowerShell."""

    def send(self, *, title: str, subtitle: str, body: str) -> None:
        env = os.environ | {
            "THOUGHT_WEB_TOAST_TITLE": title,
            "THOUGHT_WEB_TOAST_SUBTITLE": subtitle,
            "THOUGHT_WEB_TOAST_BODY": body,
        }
        # check=True: a failed toast raises, so the milestone is retried later
        # instead of being marked as notified.
        subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                _WINDOWS_TOAST_SCRIPT,
            ],
            check=True,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=15,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )


def create_notifier() -> Notifier:
    """Return the notifier matching the current operating system."""
    return WindowsNotifier() if sys.platform == "win32" else MacOsNotifier()


class DeadlineWatcher:
    """Lightweight daemon thread checking due deadline milestones every 60 seconds."""

    def __init__(
        self,
        service: ThoughtWebApplicationService,
        notifier: Notifier,
        *,
        interval_seconds: float = 60.0,
    ) -> None:
        self._service = service
        self._notifier = notifier
        self._interval = interval_seconds
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._thread = threading.Thread(
            target=self._run_loop, name="thought-web-deadlines", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()

    def _run_loop(self) -> None:
        # Check shortly after startup, then every interval_seconds
        self._stop_event.wait(3.0)
        while not self._stop_event.is_set():
            try:
                self._service.check_deadline_notifications(self._notifier)
            except Exception:
                pass
            self._stop_event.wait(self._interval)
