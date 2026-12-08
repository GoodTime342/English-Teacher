"""Practice chats through the AI teacher service (English Tutor): opening, tokens, ending, and falling back to the legacy teacher."""

import uuid
from datetime import datetime, timedelta, timezone

import httpx
import jwt
import pytest

from app.config import get_settings
from app.db import SessionLocal
from app.models import Message, Session, TeacherPersona, User
from app.services import english_tutor

SECRET = "s" * 64
URL = "https://english-tutor.example"


@pytest.fixture()
def english_tutor_on(monkeypatch):
    cfg = get_settings()
    monkeypatch.setattr(cfg, "teacher_engine", "english_tutor")
    monkeypatch.setattr(cfg, "english_tutor_url", URL + "/")
    monkeypatch.setattr(cfg, "english_tutor_api_key", "k" * 64)
    monkeypatch.setattr(cfg, "english_tutor_token_secret", SECRET)


@pytest.fixture()
def fake_service(monkeypatch):
    """English Tutor as seen from here: POST /sessions writes the session row (with its snapshot) and answers 201."""
    calls = []

    def post(url, json, headers, timeout):
        calls.append({"url": url, "json": json, "headers": headers})
        sid = uuid.uuid4()
        with SessionLocal() as db:
            db.add(Session(id=sid, user_id=uuid.UUID(json["user_id"]), scenario_id=json["scenario_id"], persona_id=None, snapshot={"persona_id": json["persona_id"]}))
            db.add(Message(session_id=sid, idx=0, role="user", text=""))  # English Tutor's hidden session-start note
            db.commit()
        return httpx.Response(201, json={"session_id": str(sid)})

    monkeypatch.setattr(english_tutor.httpx, "post", post)
    return calls


def decode(token: str) -> dict:
    return jwt.decode(token, SECRET, algorithms=["HS256"], audience="english-tutor")


def me(client) -> dict:
    return client.get("/api/users/me").json()


def test_legacy_is_the_default(client):
    r = client.post("/api/sessions", json={"scenario_id": "cafe"})
    assert r.status_code == 201
    assert "english_tutor" not in r.json()


def test_english_tutor_opens_the_session_and_hands_out_a_token(client, english_tutor_on, fake_service):
    user_id = me(client)["id"]
    r = client.post("/api/sessions", json={"scenario_id": "cafe"})
    assert r.status_code == 201
    body = r.json()
    (call,) = fake_service
    assert call["url"] == f"{URL}/sessions"
    assert call["json"] == {"user_id": user_id, "persona_id": "lan", "mode": "scenario", "scenario_id": "cafe"}
    assert call["headers"] == {"X-API-Key": "k" * 64}

    conn = body["english_tutor"]
    assert conn["url"] == URL
    claims = decode(conn["token"])
    assert (claims["sub"], claims["sid"]) == (user_id, body["id"])
    assert 0 < claims["exp"] - claims["iat"] <= 15 * 60


def test_the_learners_chosen_teacher_is_used(client, english_tutor_on, fake_service):
    user_id = uuid.UUID(me(client)["id"])
    with SessionLocal() as db:
        db.get(User, user_id).persona_id = "minh"
        db.commit()
    client.post("/api/sessions", json={"scenario_id": "cafe"})
    assert fake_service[0]["json"]["persona_id"] == "minh"


@pytest.mark.parametrize("answer", [httpx.Response(503, json={"error": {"code": "database_unavailable", "message": "x"}}), httpx.ConnectError("down")])
def test_legacy_teacher_when_english_tutor_cannot_open_it(client, english_tutor_on, monkeypatch, answer):
    def post(*args, **kwargs):
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(english_tutor.httpx, "post", post)
    r = client.post("/api/sessions", json={"scenario_id": "cafe"})
    assert r.status_code == 201
    assert "english_tutor" not in r.json()
    assert client.post(f"/api/sessions/{r.json()['id']}/reply", json={"messages": [{"role": "user", "text": "Hi"}]}).status_code == 200


def test_token_refresh(client, english_tutor_on, fake_service):
    sid = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]
    r = client.post(f"/api/sessions/{sid}/tutor-token")
    assert r.status_code == 200
    assert decode(r.json()["token"])["sid"] == sid

    other = client.post(f"/api/sessions/{sid}/tutor-token", headers={"X-Device-Id": "someone-else-0001"})
    assert other.status_code == 404


def test_no_token_for_a_legacy_session(client, english_tutor_on):
    sid = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]  # no fake service: English Tutor unreachable
    assert client.post(f"/api/sessions/{sid}/tutor-token").status_code == 409


def test_ending_scores_the_stored_conversation_and_keeps_it(client, english_tutor_on, fake_service):
    sid = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]
    with SessionLocal() as db:  # two turns as English Tutor stored them
        for idx, role, text in [(1, "assistant", "Chào bạn. What can I get for you?"), (2, "user", "I would like a coffee to go"), (3, "assistant", "Sure!")]:
            db.add(Message(session_id=uuid.UUID(sid), idx=idx, role=role, text=text, turn_id="t1"))
        db.commit()

    # what the page sends is ignored: English Tutor's rows are the conversation
    r = client.post(f"/api/sessions/{sid}/complete", json={"messages": [{"role": "user", "text": "forged"}], "seconds": 90})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "done" and body["seconds"] == 90 and body["score"] is not None
    assert [m["text"] for m in body["messages"]] == ["Chào bạn. What can I get for you?", "I would like a coffee to go", "Sure!"]
    with SessionLocal() as db:
        assert len(db.get(Session, uuid.UUID(sid)).messages) == 4  # the hidden note too: nothing rewritten
    assert client.post(f"/api/sessions/{sid}/tutor-token").status_code == 409  # ended


def test_connection_token_lasts_minutes(monkeypatch, english_tutor_on):
    now = datetime(2026, 11, 27, 9, 0, tzinfo=timezone.utc)
    user = User(id=uuid.uuid4(), device_id="x" * 8)
    conn = english_tutor.connection(user, uuid.uuid4(), now=now)
    claims = jwt.decode(conn["token"], SECRET, algorithms=["HS256"], audience="english-tutor", options={"verify_exp": False, "verify_iat": False})
    assert claims["exp"] == int((now + timedelta(minutes=english_tutor.TOKEN_MINUTES)).timestamp())
    assert conn["expires_at"] == (now + timedelta(minutes=english_tutor.TOKEN_MINUTES)).isoformat()


def add_teacher(db, tid: str, status: str = "published", description: str | None = "Cô giáo hiền.") -> None:
    db.merge(TeacherPersona(id=tid, name=tid.title(), gender="female", age_band="adult", personality="Kind.", description_vi=description, address={}, switch_greeting="Chào {learner}.", fillers={}, status=status))


@pytest.fixture()
def teachers():
    with SessionLocal() as db:
        add_teacher(db, "lan")
        add_teacher(db, "minh", description=None)
        add_teacher(db, "draft1", status="draft")
        db.commit()


def test_no_teachers_to_pick_while_the_legacy_teacher_runs(client, teachers, monkeypatch):
    monkeypatch.setattr(get_settings(), "teacher_engine", "legacy")
    assert client.get("/api/teachers").json() == {"items": []}


def test_published_teachers_with_their_vietnamese_description(client, english_tutor_on, teachers):
    items = client.get("/api/teachers").json()["items"]
    ids = [t["id"] for t in items]
    assert "draft1" not in ids and {"lan", "minh"} <= set(ids)
    lan = next(t for t in items if t["id"] == "lan")
    assert lan == {"id": "lan", "name": "Lan", "gender": "female", "age_band": "adult", "description": "Cô giáo hiền.", "avatar": None, "has_voice": False}
    assert next(t for t in items if t["id"] == "minh")["description"] == ""


def test_the_teacher_picked_for_a_chat_is_used_and_picked_first_next_time(client, english_tutor_on, fake_service, teachers):
    r = client.post("/api/sessions", json={"scenario_id": "cafe", "persona_id": "minh"})
    assert r.status_code == 201
    assert fake_service[0]["json"]["persona_id"] == "minh"
    assert me(client)["persona_id"] == "minh"
    client.post("/api/sessions", json={"scenario_id": "cafe"})  # nothing picked: the last pick
    assert fake_service[1]["json"]["persona_id"] == "minh"


@pytest.mark.parametrize("persona_id", ["draft1", "ghost"])
def test_only_a_published_teacher_can_be_picked(client, english_tutor_on, fake_service, teachers, persona_id):
    r = client.post("/api/sessions", json={"scenario_id": "cafe", "persona_id": persona_id})
    assert r.status_code == 404 and fake_service == []


def test_the_learner_sets_their_age_band(client):
    assert me(client)["age_band"] is None
    assert client.patch("/api/users/me", json={"age_band": "senior"}).json()["age_band"] == "senior"
    assert client.patch("/api/users/me", json={"age_band": "baby"}).status_code == 422
