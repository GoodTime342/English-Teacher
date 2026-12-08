"""Coming back to a practice chat: the unfinished one is kept turn by turn and picked up again, "Start over" sets it aside, and the
finished ones of a scenario can be read again."""

import uuid

from app.db import SessionLocal
from app.models import Message
from tests.assistant.test_english_tutor import english_tutor_on, fake_service  # noqa: F401 (fixtures)
from tests.general.test_api import CAFE_MESSAGES


def test_no_unfinished_chat_to_come_back_to(client):
    assert client.get("/api/sessions/active?scenario_id=cafe").json() == {"session": None}


def test_the_chat_so_far_is_kept_and_picked_up_again(client):
    sid = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]
    assert client.put(f"/api/sessions/{sid}/draft", json={"messages": CAFE_MESSAGES[:2], "seconds": 40}).status_code == 204
    assert client.put(f"/api/sessions/{sid}/draft", json={"messages": CAFE_MESSAGES, "seconds": 70}).status_code == 204  # replaces

    s = client.get("/api/sessions/active?scenario_id=cafe").json()["session"]
    assert s["id"] == sid and s["seconds"] == 70 and "english_tutor" not in s
    assert [m["text"] for m in s["messages"]] == [m["text"] for m in CAFE_MESSAGES]
    assert s["messages"][1]["fix"]["right"] == "I'd like"
    assert client.get("/api/sessions/active?scenario_id=intro").json() == {"session": None}  # another scenario

    # another learner sees nothing of it
    client.headers["X-Device-Id"] = "another-device-02"
    assert client.get("/api/sessions/active?scenario_id=cafe").json() == {"session": None}
    assert client.put(f"/api/sessions/{sid}/draft", json={"messages": [], "seconds": 1}).status_code == 404
    client.headers["X-Device-Id"] = "test-device-0001"

    # ending it scores it: nothing left to come back to, and the draft can no longer change
    assert client.post(f"/api/sessions/{sid}/complete", json={"messages": CAFE_MESSAGES, "seconds": 90}).status_code == 200
    assert client.get("/api/sessions/active?scenario_id=cafe").json() == {"session": None}
    assert client.put(f"/api/sessions/{sid}/draft", json={"messages": [], "seconds": 1}).status_code == 409


def test_start_over_sets_the_unfinished_chat_aside(client):
    old = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]
    client.put(f"/api/sessions/{old}/draft", json={"messages": CAFE_MESSAGES, "seconds": 30})
    assert client.post(f"/api/sessions/{old}/discard").status_code == 204
    assert client.get("/api/sessions/active?scenario_id=cafe").json() == {"session": None}
    # set aside: no more replies, never scored, not in the history
    assert client.post(f"/api/sessions/{old}/reply", json={"messages": [{"role": "user", "text": "Hi"}]}).status_code == 409
    assert client.post(f"/api/sessions/{old}/complete", json={"messages": CAFE_MESSAGES, "seconds": 30}).status_code == 409
    assert client.get("/api/sessions").json() == []


def test_a_new_chat_of_the_scenario_replaces_the_unfinished_one(client):
    first = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]
    other = client.post("/api/sessions", json={"scenario_id": "intro"}).json()["id"]
    second = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]
    assert client.get("/api/sessions/active?scenario_id=cafe").json()["session"]["id"] == second
    assert client.get("/api/sessions/active?scenario_id=intro").json()["session"]["id"] == other  # untouched
    assert client.post(f"/api/sessions/{first}/complete", json={"messages": [], "seconds": 1}).status_code == 409


def test_past_chats_of_one_scenario_with_their_lines(client):
    for scenario in ("cafe", "intro", "cafe"):
        sid = client.post("/api/sessions", json={"scenario_id": scenario}).json()["id"]
        client.post(f"/api/sessions/{sid}/complete", json={"messages": CAFE_MESSAGES, "seconds": 60})
    assert len(client.get("/api/sessions").json()) == 3
    cafe = client.get("/api/sessions?scenario_id=cafe").json()
    assert len(cafe) == 2 and all(s["scenario_id"] == "cafe" for s in cafe)
    one = client.get(f"/api/sessions/{cafe[0]['id']}").json()
    assert [m["text"] for m in one["messages"]] == [m["text"] for m in CAFE_MESSAGES] and one["analysis"]["score"] == one["score"]


def test_an_english_tutor_chat_comes_back_with_its_stored_lines_and_a_token(client, english_tutor_on, fake_service):  # noqa: F811
    sid = client.post("/api/sessions", json={"scenario_id": "cafe"}).json()["id"]
    with SessionLocal() as db:  # as English Tutor stored them
        for idx, role, text in [(1, "assistant", "What can I get for you?"), (2, "user", "A coffee to go")]:
            db.add(Message(session_id=uuid.UUID(sid), idx=idx, role=role, text=text))
        db.commit()
    # the page's copy is not written over English Tutor's rows; the time is kept
    assert client.put(f"/api/sessions/{sid}/draft", json={"messages": [{"role": "user", "text": "forged"}], "seconds": 50}).status_code == 204

    s = client.get("/api/sessions/active?scenario_id=cafe").json()["session"]
    assert s["id"] == sid and s["seconds"] == 50 and s["english_tutor"]["token"]
    assert [m["text"] for m in s["messages"]] == ["What can I get for you?", "A coffee to go"]  # the hidden empty note left out


def test_an_english_tutor_chat_is_not_picked_up_once_english_tutor_is_off(client, english_tutor_on, fake_service, monkeypatch):  # noqa: F811
    client.post("/api/sessions", json={"scenario_id": "cafe"})
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "teacher_engine", "legacy")
    assert client.get("/api/sessions/active?scenario_id=cafe").json() == {"session": None}
