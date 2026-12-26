"""Tests for Windows support: notifier selection, toast delivery and port safety."""

from __future__ import annotations

import subprocess
import sys
import unittest
from unittest import mock

from src.infrastructure import MacOsNotifier, WindowsNotifier, create_notifier
from src.presentation import create_server


class TestNotifierSelection(unittest.TestCase):
    def test_picks_notifier_for_platform(self) -> None:
        with mock.patch.object(sys, "platform", "win32"):
            self.assertIsInstance(create_notifier(), WindowsNotifier)
        with mock.patch.object(sys, "platform", "darwin"):
            self.assertIsInstance(create_notifier(), MacOsNotifier)


class TestWindowsNotifier(unittest.TestCase):
    def test_passes_text_as_data_not_as_script(self) -> None:
        nasty = "'; Remove-Item C:\\ -Recurse; $(calc) <b>&"
        with mock.patch("src.infrastructure.notifications.subprocess.run") as run:
            WindowsNotifier().send(title="Thought Web", subtitle=nasty, body="Yarın İş")

        args, kwargs = run.call_args
        self.assertNotIn(nasty, " ".join(args[0]))
        self.assertEqual(kwargs["env"]["THOUGHT_WEB_TOAST_SUBTITLE"], nasty)
        self.assertEqual(kwargs["env"]["THOUGHT_WEB_TOAST_BODY"], "Yarın İş")

    def test_failed_toast_raises_so_it_can_be_retried(self) -> None:
        with mock.patch(
            "src.infrastructure.notifications.subprocess.run",
            side_effect=subprocess.CalledProcessError(1, "powershell.exe"),
        ):
            with self.assertRaises(subprocess.CalledProcessError):
                WindowsNotifier().send(title="t", subtitle="s", body="b")


@unittest.skipUnless(sys.platform == "win32", "SO_REUSEADDR hazard is Windows-only")
class TestSingleInstance(unittest.TestCase):
    def test_second_server_on_same_port_is_refused(self) -> None:
        first = create_server(None, port=0)  # type: ignore[arg-type]
        try:
            with self.assertRaises(OSError):
                create_server(None, port=first.server_address[1])  # type: ignore[arg-type]
        finally:
            first.server_close()


if __name__ == "__main__":
    unittest.main()
