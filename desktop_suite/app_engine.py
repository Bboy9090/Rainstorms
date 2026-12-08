"""Bobby's Story Bench (Rainstorms) — 3-Pane Illustrated Book & Manuscript Studio."""
from __future__ import annotations

import base64
import binascii
import json
import re
from html import escape
import os
import tempfile
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Callable
from flask import Flask, jsonify, request, send_from_directory
import platform_exclusive

MAX_TEXT_LEN = 200_000
MAX_MEDIA_LEN = 12 * 1024 * 1024


class RecordError(ValueError):
    pass


def unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise RecordError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def required_text(body: dict[str, Any], name: str, *, allow_empty: bool = False, limit: int = MAX_TEXT_LEN) -> str:
    value = body.get(name)
    if not isinstance(value, str) or len(value) > limit or (not allow_empty and not value.strip()):
        raise RecordError(f"Invalid field: {name}")
    return value.strip() if not allow_empty else value


def optional_text(body: dict[str, Any], name: str, *, default: str = "", limit: int = MAX_TEXT_LEN) -> str:
    if name not in body or body[name] is None:
        return default
    value = body[name]
    if not isinstance(value, str) or len(value) > limit:
        raise RecordError(f"Invalid field: {name}")
    return value


def validate_rows(rows: Any, fields: tuple[str, ...]) -> None:
    if not isinstance(rows, list):
        raise RecordError("Expected record list")
    optional_fields = ("illustration_data_url", "notes", "updated_at")
    for row in rows:
        if not isinstance(row, dict) or not all(isinstance(row.get(key), str) for key in fields):
            raise RecordError("Invalid stored record")
        for opt in optional_fields:
            if opt in row and row[opt] is not None and not isinstance(row[opt], str):
                raise RecordError(f"Invalid optional record field: {opt}")


def empty() -> list[dict[str, Any]]:
    return []


def validate(data: Any) -> None:
    validate_rows(data, ("id", "book", "chapter", "art_prompt", "prose"))


def _db() -> Path:
    return platform_exclusive.local_data_dir("bobbys-story-bench") / "stories.json"


def read_records(path: Path, make_empty: Callable[[], Any], check: Callable[[Any], None]) -> Any:
    if path.is_symlink():
        raise RecordError("Symbolic-link store is not supported")
    try:
        raw = path.read_bytes()
    except FileNotFoundError:
        return make_empty()
    try:
        data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
        check(data)
    except (ValueError, TypeError, UnicodeError, KeyError) as exc:
        raise RecordError(
            "Existing records cannot be read; original preserved. Restore a reviewed backup before saving."
        ) from exc
    return data


def _write_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False).encode("utf-8")
    pending: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=path.parent, prefix=f"{path.name}.", suffix=".tmp", delete=False
        ) as out:
            pending = Path(out.name)
            out.write(payload)
            out.flush()
            os.fsync(out.fileno())
        os.replace(pending, path)
        pending = None
    finally:
        if pending is not None:
            pending.unlink(missing_ok=True)


class _AbortMutation(Exception):
    def __init__(self, result: Any):
        self.result = result


def mutate_records(
    path: Path,
    make_empty: Callable[[], Any],
    check: Callable[[Any], None],
    mutator: Callable[[Any], Any],
) -> tuple[Any, Any]:
    """Acquire an exclusive lock, read/validate existing records, apply mutator, validate, and write atomically."""
    path.parent.mkdir(parents=True, exist_ok=True)
    lock = path.with_name(f"{path.name}.write-lock")
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError as exc:
        raise RecordError(
            "Another save is active or a previous save was interrupted. Review the lock before retrying."
        ) from exc
    try:
        os.close(fd)
        data = read_records(path, make_empty, check)
        try:
            result = mutator(data)
        except _AbortMutation as abort:
            return data, abort.result
        check(data)
        _write_atomic(path, data)
        return data, result
    finally:
        lock.unlink(missing_ok=True)


def new_entry(body: Any) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise RecordError("Expected JSON object")
    now = datetime.now().isoformat(timespec="seconds")
    return {
        "id": f"ch-{uuid.uuid4().hex[:8]}",
        "book": required_text(body, "book", limit=500),
        "chapter": required_text(body, "chapter", limit=500),
        "art_prompt": optional_text(body, "art_prompt").strip(),
        "illustration_data_url": optional_text(body, "illustration_data_url", limit=MAX_MEDIA_LEN),
        "notes": optional_text(body, "notes").strip(),
        "prose": optional_text(body, "prose"),
        "updated_at": now,
    }


def apply_chapter_update(cur: dict[str, Any], body: Any) -> dict[str, Any]:
    if not isinstance(body, dict):
        raise RecordError("Expected JSON object")
    updated = dict(cur)
    if "book" in body:
        updated["book"] = required_text(body, "book", limit=500)
    elif not isinstance(updated.get("book"), str) or not updated["book"].strip():
        raise RecordError("Invalid field: book")
    if "chapter" in body:
        updated["chapter"] = required_text(body, "chapter", limit=500)
    elif not isinstance(updated.get("chapter"), str) or not updated["chapter"].strip():
        raise RecordError("Invalid field: chapter")
    if "art_prompt" in body:
        updated["art_prompt"] = optional_text(body, "art_prompt").strip()
    if "illustration_data_url" in body:
        updated["illustration_data_url"] = optional_text(
            body, "illustration_data_url", limit=MAX_MEDIA_LEN
        )
    if "notes" in body:
        updated["notes"] = optional_text(body, "notes").strip()
    if "prose" in body:
        updated["prose"] = optional_text(body, "prose")
    updated["updated_at"] = datetime.now().isoformat(timespec="seconds")
    return updated


def load_stories() -> list[dict[str, Any]]:
    return read_records(_db(), empty, validate)


def save_record(body: Any) -> list[dict[str, Any]]:
    entry = new_entry(body)
    data, _ = mutate_records(_db(), empty, validate, lambda items: items.append(entry))
    return data


def save_stories(items: list[dict[str, Any]]) -> None:
    """Atomic validated save helper."""
    validate(items)
    path = _db()
    path.parent.mkdir(parents=True, exist_ok=True)
    lock = path.with_name(f"{path.name}.write-lock")
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    except FileExistsError as exc:
        raise RecordError(
            "Another save is active or a previous save was interrupted. Review the lock before retrying."
        ) from exc
    try:
        os.close(fd)
        if path.exists() or path.is_symlink():
            read_records(path, empty, validate)
        _write_atomic(path, items)
    finally:
        lock.unlink(missing_ok=True)


def safe_html_image(value: str) -> str:
    """Permit inline raster data only; never interpret stored text as markup."""
    match = re.fullmatch(
        r"data:image/(?:png|jpeg|jpg|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon);base64,([A-Za-z0-9+/]+={0,2})",
        value,
        flags=re.IGNORECASE,
    )
    if not match or len(value) > MAX_MEDIA_LEN:
        raise RecordError("HTML export requires a supported inline raster illustration; original record preserved")
    try:
        if not base64.b64decode(match.group(1), validate=True):
            raise ValueError("Empty illustration")
    except (ValueError, binascii.Error) as exc:
        raise RecordError("Invalid illustration encoding; original record preserved") from exc
    return escape(value, quote=True)


def write_unique_export(directory: Path, stamp: str, extension: str, content: str) -> tuple[Path, int]:
    """Exclusive file creation prevents overwriting previous export versions."""
    directory.mkdir(parents=True, exist_ok=True)
    payload = content.encode("utf-8")
    path = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=directory, prefix=f"manuscript_{stamp}_", suffix=f".{extension}", delete=False
        ) as out:
            path = Path(out.name)
            out.write(payload)
            out.flush()
            os.fsync(out.fileno())
        return path, len(payload)
    except BaseException:
        if path is not None:
            path.unlink(missing_ok=True)
        raise


def create_app(port: int, bundle_root: Path, meta: dict[str, Any]) -> Flask:
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024
    ui_dir, assets_dir = bundle_root / "ui", bundle_root / "assets"

    @app.before_request
    def local_only():
        host = f"127.0.0.1:{port}"
        origin = request.headers.get("Origin")
        if request.host != host or (origin and origin != f"http://{host}"):
            return jsonify({"ok": False, "error": "Invalid local request origin"}), 403
        return None

    @app.route("/")
    def index():
        return send_from_directory(ui_dir, "index.html")

    @app.route("/assets/<path:f>")
    def assets(f: str):
        return send_from_directory(assets_dir, f)

    @app.route("/api/health")
    def health():
        try:
            load_stories()
        except (RecordError, OSError) as exc:
            return jsonify({
                "ok": False,
                "app": meta["title"],
                "storage_path": str(_db()),
                "error": str(exc),
            }), 503
        return jsonify({"ok": True, "app": meta["title"], "storage_path": str(_db())})

    @app.route("/api/platform")
    def plat():
        return jsonify(platform_exclusive.get_system_overview())

    @app.route("/api/chapters", methods=["GET", "POST"])
    def chapters():
        if request.method == "GET":
            try:
                items = load_stories()
            except (RecordError, OSError) as exc:
                return jsonify({"ok": False, "error": str(exc), "storage_path": str(_db())}), 503
            return jsonify({"ok": True, "chapters": items, "storage_path": str(_db())})

        if not request.is_json:
            return jsonify({"ok": False, "error": "JSON required"}), 415
        body = request.get_json(silent=True)
        try:
            chap = new_entry(body)
        except RecordError as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        try:
            items, _ = mutate_records(_db(), empty, validate, lambda rows: rows.append(chap))
        except (RecordError, OSError) as exc:
            return jsonify({"ok": False, "error": str(exc)}), 503
        return jsonify({"ok": True, "chapter": chap, "chapters": items})

    @app.route("/api/chapters/<chap_id>", methods=["PUT", "DELETE"])
    def chapter_item(chap_id: str):
        if request.method == "PUT":
            if not request.is_json:
                return jsonify({"ok": False, "error": "JSON required"}), 415
            body = request.get_json(silent=True)
            if not isinstance(body, dict):
                return jsonify({"ok": False, "error": "Expected JSON object"}), 400
            try:
                # Validate input fields upfront before acquiring the store lock
                apply_chapter_update(
                    {"id": chap_id, "book": "check", "chapter": "check", "art_prompt": "", "prose": ""},
                    body,
                )
            except RecordError as exc:
                return jsonify({"ok": False, "error": str(exc)}), 400

            def _do_update(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
                idx = next((i for i, c in enumerate(rows) if c.get("id") == chap_id), -1)
                if idx < 0:
                    raise _AbortMutation(None)
                updated = apply_chapter_update(rows[idx], body)
                rows[idx] = updated
                return updated

            try:
                items, cur = mutate_records(_db(), empty, validate, _do_update)
            except (RecordError, OSError) as exc:
                return jsonify({"ok": False, "error": str(exc)}), 503
            if cur is None:
                return jsonify({"ok": False, "error": f"Chapter not found: {chap_id}"}), 404
            return jsonify({"ok": True, "chapter": cur, "chapters": items})

        # DELETE
        def _do_delete(rows: list[dict[str, Any]]) -> dict[str, Any] | None:
            idx = next((i for i, c in enumerate(rows) if c.get("id") == chap_id), -1)
            if idx < 0:
                raise _AbortMutation(None)
            return rows.pop(idx)

        try:
            items, removed = mutate_records(_db(), empty, validate, _do_delete)
        except (RecordError, OSError) as exc:
            return jsonify({"ok": False, "error": str(exc)}), 503
        if removed is None:
            return jsonify({"ok": False, "error": f"Chapter not found: {chap_id}"}), 404
        return jsonify({"ok": True, "deleted": removed["id"], "chapters": items})

    @app.route("/api/export", methods=["POST"])
    def export_manuscript():
        if not request.is_json:
            return jsonify({"ok": False, "error": "JSON required"}), 415
        b = request.get_json(silent=True)
        if not isinstance(b, dict):
            return jsonify({"ok": False, "error": "Expected JSON object"}), 400
        fmt = b.get("format", "md")
        if not isinstance(fmt, str) or fmt.lower() not in ("md", "html", "json"):
            return jsonify({"ok": False, "error": "Unsupported export format"}), 400
        fmt = fmt.lower()
        try:
            items = load_stories()
        except (RecordError, OSError) as exc:
            return jsonify({"ok": False, "error": str(exc)}), 503
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        try:
            if fmt == "json":
                content = json.dumps(
                    {"exported_at": datetime.now().isoformat(), "chapters": items},
                    indent=2, ensure_ascii=False, allow_nan=False,
                )
            elif fmt == "html":
                sections = []
                for c in items:
                    image = c.get("illustration_data_url")
                    img_html = (
                        f'<img src="{safe_html_image(image)}" style="max-width:100%;border-radius:10px;margin:12px 0;" alt="Chapter illustration" />'
                        if image else ""
                    )
                    prose_html = (
                        "<p>"
                        + "</p><p>".join(escape(ln) for ln in (c.get("prose") or "").splitlines() if ln.strip())
                        + "</p>"
                    )
                    sections.append(
                        f"<section><h2>{escape(c.get('book',''))} — {escape(c.get('chapter',''))}</h2>"
                        f"<blockquote>{escape(c.get('art_prompt',''))}</blockquote>{img_html}{prose_html}</section>"
                    )
                content = (
                    "<!DOCTYPE html><html><head><meta charset='utf-8'><title>Compiled Manuscript</title>"
                    "<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">"
                    "<style>body{font-family:Georgia,serif;max-width:740px;margin:40px auto;line-height:1.7;"
                    "color:#111;padding:0 20px;}blockquote{color:#555;border-left:3px solid #D6B879;padding-left:12px;}"
                    "</style></head><body>" + "\n<hr>\n".join(sections) + "</body></html>"
                )
            else:
                content = "\n\n---\n\n".join(
                    f"# {c.get('book','')} — {c.get('chapter','')}\n\n> **Art Direction:** {c.get('art_prompt','')}\n\n{c.get('prose','')}"
                    for c in items
                )
        except (RecordError, ValueError) as exc:
            return jsonify({"ok": False, "error": str(exc)}), 400
        try:
            export_dir = platform_exclusive.local_data_dir("bobbys-story-bench") / "exports"
            out_path, written = write_unique_export(export_dir, stamp, fmt, content)
        except OSError as exc:
            return jsonify({"ok": False, "error": f"Export failed: {exc}"}), 503
        return jsonify({"ok": True, "path": str(out_path), "bytes": written, "chapter_count": len(items)})

    return app


def start_server(port: int, bundle_root: Path, meta: dict[str, Any]) -> None:
    create_app(port, bundle_root, meta).run(host="127.0.0.1", port=port, debug=False, use_reloader=False)
