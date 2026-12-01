"""The chat assistant keeps the learner's latest five conversations."""

import uuid

from app.services import assistant_history


def say(client, text, chat_id=None, earlier=()):
    body = {"messages": [*earlier, {"role": "user", "text": text}]}
    if chat_id:
        body["chat_id"] = chat_id
    r = client.post("/api/assistant/chat", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def test_the_first_message_starts_a_saved_conversation_with_a_title(client):
    r = say(client, "what does rude mean")
    assert r["chat_id"] and r["reply"]
    chats = client.get("/api/assistant/chats").json()
    assert [(c["id"], c["title"], c["messages"]) for c in chats] == [(r["chat_id"], "what does rude mean", 2)]


def test_the_next_messages_go_into_the_same_conversation(client):
    a = say(client, "hello")
    b = say(client, "what does rude mean", a["chat_id"], earlier=[{"role": "user", "text": "hello"}, {"role": "assistant", "text": a["reply"]}])
    assert b["chat_id"] == a["chat_id"]
    saved = client.get(f"/api/assistant/chats/{a['chat_id']}").json()
    assert [m["role"] for m in saved["messages"]] == ["user", "assistant", "user", "assistant"]
    assert saved["messages"][0]["text"] == "hello" and saved["messages"][2]["text"] == "what does rude mean"
    assert len(client.get("/api/assistant/chats").json()) == 1


def test_only_the_newest_line_is_added_even_if_the_page_sends_less_history(client):
    a = say(client, "one")
    say(client, "two", a["chat_id"])  # the page sent only the new line
    say(client, "three", a["chat_id"], earlier=[{"role": "user", "text": "ignored history"}])
    texts = [m["text"] for m in client.get(f"/api/assistant/chats/{a['chat_id']}").json()["messages"] if m["role"] == "user"]
    assert texts == ["one", "two", "three"]


def test_only_five_are_kept_and_the_oldest_goes(client):
    ids = [say(client, f"talk {i}")["chat_id"] for i in range(7)]
    listed = [c["id"] for c in client.get("/api/assistant/chats").json()]
    assert len(listed) == assistant_history.MAX_CHATS == 5
    assert listed == ids[:1:-1]  # the last five, newest first
    assert client.get(f"/api/assistant/chats/{ids[0]}").status_code == 404 and client.get(f"/api/assistant/chats/{ids[1]}").status_code == 404


def test_using_an_old_conversation_brings_it_to_the_top(client):
    ids = [say(client, f"talk {i}")["chat_id"] for i in range(3)]
    say(client, "again", ids[0])
    assert [c["id"] for c in client.get("/api/assistant/chats").json()][0] == ids[0]


def test_a_conversation_can_be_deleted(client):
    a = say(client, "bye")
    assert client.delete(f"/api/assistant/chats/{a['chat_id']}").status_code == 204
    assert client.get("/api/assistant/chats").json() == []
    assert client.delete(f"/api/assistant/chats/{a['chat_id']}").status_code == 204  # nothing to delete is fine


def test_one_learner_cannot_read_or_continue_or_delete_anothers(client):
    a = say(client, "private")
    client.headers["X-Device-Id"] = "another-device-02"
    assert client.get("/api/assistant/chats").json() == []
    assert client.get(f"/api/assistant/chats/{a['chat_id']}").status_code == 404
    client.delete(f"/api/assistant/chats/{a['chat_id']}")
    b = say(client, "mine", a["chat_id"])  # an id that is not theirs starts a new conversation
    assert b["chat_id"] != a["chat_id"]
    client.headers["X-Device-Id"] = "test-device-0001"
    assert [m["text"] for m in client.get(f"/api/assistant/chats/{a['chat_id']}").json()["messages"]][0] == "private"
    assert len(client.get("/api/assistant/chats/").json()) == 1


def test_a_long_conversation_keeps_its_latest_messages_only(client, monkeypatch):
    monkeypatch.setattr(assistant_history, "MAX_MESSAGES", 6)
    a = say(client, "m0")
    for i in range(1, 6):
        say(client, f"m{i}", a["chat_id"])
    saved = client.get(f"/api/assistant/chats/{a['chat_id']}").json()["messages"]
    assert len(saved) == 6 and saved[-2]["text"] == "m5"


def test_long_titles_are_cut_and_an_unknown_id_is_a_404(client):
    a = say(client, "word " * 40)
    assert len(client.get("/api/assistant/chats").json()[0]["title"]) <= assistant_history.TITLE_LENGTH
    assert client.get(f"/api/assistant/chats/{uuid.uuid4()}").status_code == 404
    assert client.get("/api/assistant/chats/not-a-uuid").status_code == 422
    assert a["chat_id"]


def test_times_say_they_are_utc(client):
    say(client, "hi")
    assert client.get("/api/assistant/chats").json()[0]["updated_at"].endswith("+00:00")


def test_a_spoken_conversation_is_kept_with_both_sides(client):
    r = client.post("/api/assistant/talk", json={"messages": [{"role": "user", "text": "Can you hear me?"}, {"role": "assistant", "text": "Yes, loud and clear!"}]})
    assert r.status_code == 200, r.text
    saved = client.get(f"/api/assistant/chats/{r.json()['chat_id']}").json()
    assert saved["messages"][1]["text"] == "Yes, loud and clear!"
    assert client.get("/api/assistant/chats").json()[0]["title"].startswith("🎙")
