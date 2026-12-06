"""Test harness: run the Story Bench API + built web app on fake providers.

Usage: python tests/e2e/storybench/fake_server.py <backend dir> <port>

The /__fake routes exist only in this harness, never in the real server.

No database, no AI provider, no network. The fake LLM answers each prompt with
the JSON example embedded in that prompt, so responses have the shape the
server expects.
"""

import json
import os
import re
import secrets
import sys

os.environ["JWT_SECRET"] = secrets.token_urlsafe(48)
for k in ("OPENAI_API_KEY", "GEMINI_API_KEY", "GROQ_API_KEY", "MONGO_URL"):
    os.environ.pop(k, None)
sys.path.insert(0, sys.argv[1])  # backend dir

import uvicorn  # noqa: E402
import server  # noqa: E402
from test_project_ownership import _FakeDB  # noqa: E402

CALLS = []


def _first_json(text):
    for m in re.finditer(r"[\[{]", text):
        start = m.start()
        depth = 0
        in_str = False
        esc = False
        for i in range(start, len(text)):
            c = text[i]
            if in_str:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == '"':
                    in_str = False
                continue
            if c == '"':
                in_str = True
            elif c in "[{":
                depth += 1
            elif c in "]}":
                depth -= 1
                if depth == 0:
                    try:
                        val = json.loads(text[start : i + 1])
                        if isinstance(val, (list, dict)) and val:
                            return text[start : i + 1]
                    except Exception:
                        pass
                    break
    return "{}"


async def fake_llm(system_message, user_message):
    CALLS.append(user_message[:80])
    if '"outline"' in user_message and '"hook"' in user_message:
        return json.dumps(
            {
                "title": "Flicker Finds the Way",
                "hook": "What if the smallest light could guide someone home?",
                "summary": "A shy firefly helps a lost turtle find home.",
                "theme": "kindness",
                "characters": [
                    {"name": "Flicker", "role": "hero", "description": "A shy firefly"}
                ],
                "outline": [
                    f"Beat {i}: Flicker glows a little brighter." for i in range(1, 5)
                ],
            }
        )
    idx = user_message.find("Return JSON")
    return _first_json(user_message[idx:] if idx >= 0 else user_message)


server._llm_chat = fake_llm
server.db = _FakeDB()
server.init_lore_engine(server.db, fake_llm)
server.app.router.on_startup.clear()


async def _calls():
    return {"count": len(CALLS), "calls": CALLS}


async def _seed_pool():
    """Test harness only: one safe entry and two blocked entries."""
    import uuid

    ids = {}
    for name, extra in (
        ("Safe Lantern Fox", {}),
        ("BLOCKED Copied Hero", {"flag_suspected_copying": True}),
        ("BLOCKED Unsafe Tale", {"safety_level": "flagged"}),
    ):
        eid = str(uuid.uuid4())
        doc = {
            "id": eid,
            "owner_user_id": "harness-owner",
            "source_id": eid,
            "source_type": "character",
            "source_app": "rainstorms",
            "title": name,
            "name": name,
            "visibility": "shared_archetype",
            "safety_level": "safe",
            "flag_suspected_copying": False,
            "created_at": "2026-12-04T00:00:00",
        }
        doc.update(extra)
        server.db.shared_lore_pool.docs.append(doc)
        ids[name] = eid
    return ids


for path, fn, methods in (
    ("/__fake/llm_calls", _calls, ["GET"]),
    ("/__fake/seed_pool", _seed_pool, ["POST"]),
):
    server.app.add_api_route(path, fn, methods=methods)
    server.app.router.routes.insert(0, server.app.router.routes.pop())


uvicorn.run(server.app, host="127.0.0.1", port=int(sys.argv[2]), log_level="warning")
