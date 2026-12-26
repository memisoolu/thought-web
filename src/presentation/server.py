"""Zero-dependency local HTTP server exposing the ThoughtWeb Application Service."""

from __future__ import annotations

import json
import mimetypes
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from src.application import ThoughtWebApplicationService
from src.domain import DomainError, ThoughtNotFoundError
from src.infrastructure import AiSettingsRepository

WEB_DIR = Path(__file__).parent / "web"


class ThoughtWebRequestHandler(BaseHTTPRequestHandler):
    service: ThoughtWebApplicationService  # injected on handler subclass
    ai_settings_repo: AiSettingsRepository | None = None  # injected on handler subclass

    def log_message(self, format: str, *args: Any) -> None:
        # Keep terminal output quiet and clean
        pass

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/web":
            self._send_json(HTTPStatus.OK, self.service.get_snapshot())
            return

        if path == "/api/ai/settings":
            if self.ai_settings_repo is None:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "AI settings unavailable."})
                return
            settings = self.ai_settings_repo.load()
            self._send_json(HTTPStatus.OK, settings.to_public_dict())
            return

        if path == "/api/search":
            params = parse_qs(parsed.query)
            query = params.get("q", [""])[0]
            self._send_json(
                HTTPStatus.OK, {"results": self.service.search_thoughts(query)}
            )
            return

        if path.startswith("/api/thoughts/") and path.endswith("/context"):
            thought_id = path[len("/api/thoughts/") : -len("/context")].strip("/")
            try:
                ctx = self.service.get_thought_context(thought_id)
                self._send_json(HTTPStatus.OK, ctx)
            except ThoughtNotFoundError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
            return

        self._serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        body = self._read_json_body()
        if body is None:
            return

        try:
            if path == "/api/undo":
                result = self.service.undo()
                self._send_json(HTTPStatus.OK, result)
                return

            if path == "/api/redo":
                result = self.service.redo()
                self._send_json(HTTPStatus.OK, result)
                return

            if path == "/api/web/reset":
                mode = str(body.get("mode", "empty"))
                result = self.service.reset_web(mode=mode)
                self._send_json(HTTPStatus.OK, result)
                return

            if path == "/api/ai/settings":
                if self.ai_settings_repo is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "AI settings unavailable."})
                    return
                updated = self.ai_settings_repo.update(body)
                self._send_json(HTTPStatus.OK, updated.to_public_dict())
                return

            if path.startswith("/api/thoughts/") and path.endswith("/draft-note"):
                if self.ai_settings_repo is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "AI advisor unavailable."})
                    return
                thought_id = path[len("/api/thoughts/") : -len("/draft-note")].strip("/")
                prompt = str(body.get("prompt", ""))
                try:
                    advisor = self.ai_settings_repo.build_advisor()
                    result = self.service.draft_thought_note(
                        thought_id=thought_id,
                        advisor=advisor,
                        prompt=prompt,
                    )
                    self._send_json(HTTPStatus.OK, result)
                except RuntimeError as exc:
                    self._send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
                return

            if path.startswith("/api/thoughts/") and path.endswith("/expand"):
                if self.ai_settings_repo is None:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": "AI advisor unavailable."})
                    return
                thought_id = path[len("/api/thoughts/") : -len("/expand")].strip("/")
                hint = str(body.get("hint", ""))
                try:
                    advisor = self.ai_settings_repo.build_advisor()
                    result = self.service.expand_thought(
                        thought_id=thought_id,
                        advisor=advisor,
                        hint=hint,
                    )
                    self._send_json(HTTPStatus.OK, result)
                except RuntimeError as exc:
                    self._send_json(HTTPStatus.BAD_GATEWAY, {"error": str(exc)})
                return

            if path == "/api/thoughts/root":
                result = self.service.create_root_thought(
                    title=str(body.get("title", "Untitled")),
                    x=float(body.get("x", 0.0)),
                    y=float(body.get("y", 0.0)),
                    color=body.get("color"),
                    note=str(body.get("note", "")),
                )
                self._send_json(HTTPStatus.CREATED, result)
                return

            if path == "/api/links/toggle":
                result = self.service.toggle_cross_link(
                    source_id=str(body["sourceId"]),
                    target_id=str(body["targetId"]),
                    label=str(body.get("label", "")),
                )
                self._send_json(HTTPStatus.OK, result)
                return

            if path.startswith("/api/thoughts/") and path.endswith("/children"):
                parent_id = path[len("/api/thoughts/") : -len("/children")].strip("/")
                result = self.service.sprout_child_thought(
                    parent_id=parent_id,
                    title=str(body.get("title", "New thought")),
                    x=float(body["x"]) if body.get("x") is not None else None,
                    y=float(body["y"]) if body.get("y") is not None else None,
                    color=body.get("color"),
                    note=str(body.get("note", "")),
                )
                self._send_json(HTTPStatus.CREATED, result)
                return

            if path.startswith("/api/thoughts/") and path.endswith("/move"):
                thought_id = path[len("/api/thoughts/") : -len("/move")].strip("/")
                result = self.service.move_thought(
                    thought_id=thought_id,
                    dx=float(body.get("dx", 0.0)),
                    dy=float(body.get("dy", 0.0)),
                    move_subtree=bool(body.get("moveSubtree", True)),
                )
                self._send_json(HTTPStatus.OK, result)
                return

            if path.startswith("/api/thoughts/") and path.endswith("/reparent"):
                thought_id = path[len("/api/thoughts/") : -len("/reparent")].strip("/")
                raw_parent = body.get("newParentId")
                result = self.service.reparent_thought(
                    thought_id=thought_id,
                    new_parent_id=str(raw_parent) if raw_parent is not None else None,
                )
                self._send_json(HTTPStatus.OK, result)
                return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
        except ThoughtNotFoundError as exc:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
        except (DomainError, KeyError, TypeError, ValueError) as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})

    def do_PATCH(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/thoughts/"):
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return

        body = self._read_json_body()
        if body is None:
            return

        thought_id = path[len("/api/thoughts/") :].strip("/")
        try:
            result = self.service.update_thought(
                thought_id=thought_id,
                title=body["title"] if "title" in body else None,
                note=body["note"] if "note" in body else None,
                color=body["color"] if body.get("color") is not None else None,
                clear_color=("color" in body and body["color"] is None),
                size=float(body["size"]) if body.get("size") is not None else None,
                status=str(body["status"]) if body.get("status") is not None else None,
                deadline=str(body["deadline"]) if body.get("deadline") else None,
                clear_deadline=("deadline" in body and not body["deadline"]),
            )
            self._send_json(HTTPStatus.OK, result)
        except ThoughtNotFoundError as exc:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
        except (DomainError, TypeError, ValueError) as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/thoughts/"):
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
            return

        thought_id = path[len("/api/thoughts/") :].strip("/")
        try:
            result = self.service.delete_thought(thought_id=thought_id)
            self._send_json(HTTPStatus.OK, result)
        except ThoughtNotFoundError as exc:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})

    def _read_json_body(self) -> dict[str, Any] | None:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                raise ValueError("Expected JSON object.")
            return parsed
        except (json.JSONDecodeError, ValueError) as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid JSON: {exc}"})
            return None

    def _send_json(self, status: HTTPStatus, payload: dict[str, Any]) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(encoded)

    def _serve_static(self, url_path: str) -> None:
        rel = "index.html" if url_path in ("/", "") else url_path.lstrip("/")
        candidate = (WEB_DIR / rel).resolve()
        try:
            candidate.relative_to(WEB_DIR.resolve())
        except ValueError:
            self.send_error(HTTPStatus.FORBIDDEN)
            return

        if not candidate.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        content_type, _ = mimetypes.guess_type(str(candidate))
        data = candidate.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


class ThoughtWebHttpServer(ThreadingHTTPServer):
    # On Windows SO_REUSEADDR lets a second instance bind the same port, and two
    # running instances would silently overwrite each other's saved thoughts.
    allow_reuse_address = sys.platform != "win32"


def create_server(
    service: ThoughtWebApplicationService,
    host: str = "127.0.0.1",
    port: int = 8765,
    ai_settings_repo: AiSettingsRepository | None = None,
) -> ThreadingHTTPServer:
    handler_cls = type(
        "BoundThoughtWebHandler",
        (ThoughtWebRequestHandler,),
        {"service": service, "ai_settings_repo": ai_settings_repo},
    )
    return ThoughtWebHttpServer((host, port), handler_cls)


def run_server(
    service: ThoughtWebApplicationService,
    host: str = "127.0.0.1",
    port: int = 8765,
    ai_settings_repo: AiSettingsRepository | None = None,
) -> None:
    server = create_server(
        service, host=host, port=port, ai_settings_repo=ai_settings_repo
    )
    print(f"thought-web running at http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down thought-web.")
    finally:
        server.server_close()
