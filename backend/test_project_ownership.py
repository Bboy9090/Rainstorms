"""Object-level authorization tests for project-scoped routes.

Runs entirely in-process: an in-memory document store replaces the database
and no AI provider is called.
"""

import os
import secrets
import uuid

os.environ.setdefault("JWT_SECRET", secrets.token_urlsafe(48))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402
from mongo_pg import _match  # noqa: E402


class _Cursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, *args, **kwargs):
        return self

    def limit(self, n):
        self._docs = self._docs[:n]
        return self

    async def to_list(self, n=None):
        return list(self._docs if n is None else self._docs[:n])


class _Collection:
    def __init__(self):
        self.docs = []

    async def insert_one(self, doc):
        self.docs.append(dict(doc))

    async def find_one(self, flt=None, *args, **kwargs):
        for doc in self.docs:
            if _match(doc, flt or {}):
                return dict(doc)
        return None

    def find(self, flt=None, *args, **kwargs):
        return _Cursor([dict(d) for d in self.docs if _match(d, flt or {})])

    async def update_one(self, flt, update, upsert=False):
        for doc in self.docs:
            if _match(doc, flt):
                doc.update(update.get("$set", {}))
                return

    async def delete_one(self, flt):
        for i, doc in enumerate(self.docs):
            if _match(doc, flt):
                del self.docs[i]
                return

    async def delete_many(self, flt):
        self.docs = [d for d in self.docs if not _match(d, flt)]

    async def count_documents(self, flt=None):
        return len([d for d in self.docs if _match(d, flt or {})])


class _FakeDB:
    def __init__(self):
        self._collections = {}

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return self._collections.setdefault(name, _Collection())


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(server, "db", _FakeDB())
    return TestClient(server.app)


def _register(client):
    email = f"parent-{uuid.uuid4().hex[:8]}@example.test"
    res = client.post(
        "/api/auth/register", json={"email": email, "password": "Correct-Horse-9!"}
    )
    assert res.status_code == 200, res.text
    body = res.json()
    return body["user"]["id"], {"Authorization": f"Bearer {body['token']}"}


def _project(client, headers):
    res = client.post(
        "/api/projects",
        json={
            "title": "Ember",
            "original_idea": "a small dragon",
            "tone": "warm",
            "age_range": "4-7",
            "page_count": 4,
        },
        headers=headers,
    )
    assert res.status_code == 200, res.text
    project_id = res.json()["id"]
    res = client.post(
        f"/api/projects/{project_id}/pages",
        json={
            "project_id": project_id,
            "page_number": 1,
            "outline_beat": "Beat 1",
            "page_text": "Once.",
        },
        headers=headers,
    )
    assert res.status_code == 200, res.text
    return project_id, res.json()["id"]


def test_owner_can_read_edit_and_export(client):
    _, owner = _register(client)
    project_id, page_id = _project(client, owner)
    assert client.get(f"/api/projects/{project_id}", headers=owner).status_code == 200
    res = client.put(
        f"/api/pages/{page_id}", json={"page_text": "Twice."}, headers=owner
    )
    assert res.status_code == 200, res.text
    res = client.get(f"/api/projects/{project_id}/export/text", headers=owner)
    assert res.status_code == 200 and "Twice." in res.text


@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/api/projects/{p}"),
        ("put", "/api/projects/{p}"),
        ("delete", "/api/projects/{p}"),
        ("get", "/api/projects/{p}/pages"),
        ("put", "/api/pages/{g}"),
        ("get", "/api/projects/{p}/export/text"),
        ("get", "/api/projects/{p}/export/json"),
        ("get", "/api/projects/{p}/story-memory"),
    ],
)
def test_other_users_and_anonymous_are_rejected(client, method, path):
    _, owner = _register(client)
    _, intruder = _register(client)
    project_id, page_id = _project(client, owner)
    url = path.format(p=project_id, g=page_id)
    kwargs = {"json": {"page_text": "hijacked"}} if method == "put" else {}

    assert getattr(client, method)(url, **kwargs).status_code == 401
    assert getattr(client, method)(url, headers=intruder, **kwargs).status_code == 404
    forged = {"Authorization": "Bearer not-a-real-token"}
    assert getattr(client, method)(url, headers=forged, **kwargs).status_code == 401

    # The owner's data is untouched after the rejected attempts.
    assert client.get(f"/api/projects/{project_id}", headers=owner).status_code == 200
    pages = client.get(f"/api/projects/{project_id}/pages", headers=owner).json()
    assert pages[0]["page_text"] == "Once."


def test_project_update_cannot_reassign_ownership(client):
    owner_id, owner = _register(client)
    intruder_id, _ = _register(client)
    project_id, _ = _project(client, owner)
    res = client.put(
        f"/api/projects/{project_id}",
        json={"user_id": intruder_id, "visibility": "public_template", "title": "New"},
        headers=owner,
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["user_id"] == owner_id
    assert body["visibility"] == "private"
    assert body["title"] == "New"


def test_token_signed_with_other_key_is_rejected(client):
    import jwt

    user_id, _ = _register(client)
    forged = jwt.encode(
        {"user_id": user_id, "email": "x@example.test"},
        "attacker-chosen-key-attacker-chosen-key",
        algorithm="HS256",
    )
    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"})
    assert res.status_code == 401
    none_alg = jwt.encode({"user_id": user_id}, None, algorithm="none")
    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {none_alg}"})
    assert res.status_code == 401


def _pool_entry(owner_id, **overrides):
    entry = {
        "id": str(uuid.uuid4()),
        "owner_user_id": owner_id,
        "source_id": str(uuid.uuid4()),
        "source_type": "character",
        "source_app": "rainstorms",
        "title": "Brave Firefly",
        "visibility": "shared_archetype",
        "safety_level": "safe",
        "flag_suspected_copying": False,
        "created_at": "2026-12-04T00:00:00",
    }
    entry.update(overrides)
    server.db.shared_lore_pool.docs.append(entry)
    return entry["id"]


def test_blocked_lore_entry_stays_blocked(client):
    owner_id, owner = _register(client)
    _, other = _register(client)
    blocked = _pool_entry(owner_id, flag_suspected_copying=True)
    unsafe = _pool_entry(owner_id, safety_level="flagged")

    for headers in (owner, other):
        for body in (
            {"flag_suspected_copying": False},
            {"flag_admin_reviewed": True},
        ):
            res = client.put(
                f"/api/lore-pool/{blocked}/flag", json=body, headers=headers
            )
            assert res.status_code in (403, 404), res.text
    assert client.put(f"/api/lore-pool/{blocked}/flag", json={}).status_code == 401

    for entry_id in (blocked, unsafe):
        assert client.get(f"/api/shared-lore-pool/{entry_id}").status_code == 403
    listed = {e["id"] for e in client.get("/api/shared-lore-pool").json()}
    assert blocked not in listed and unsafe not in listed


def test_reader_can_report_entry_and_it_is_withdrawn(client):
    owner_id, _ = _register(client)
    _, reader = _register(client)
    entry_id = _pool_entry(owner_id)
    assert client.get(f"/api/shared-lore-pool/{entry_id}").status_code == 200

    res = client.put(
        f"/api/lore-pool/{entry_id}/flag",
        json={"flag_suspected_copying": True},
        headers=reader,
    )
    assert res.status_code == 200, res.text
    assert client.get(f"/api/shared-lore-pool/{entry_id}").status_code == 403
    listed = {e["id"] for e in client.get("/api/shared-lore-pool").json()}
    assert entry_id not in listed
