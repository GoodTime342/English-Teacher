"""An admin looking after the placement test: add, edit, hide and delete, and what a learner and the seed see of it."""
from scripts.seed import seed
from tests.admin.test_admin import boss  # noqa: F401  (the fixture of the admin tests)

BODY = {"level": "A1", "prompt": "  I ___ a student. ", "options": ["am", "is", "are", "be"], "answer": 0}


def all_questions(client):
    return client.get("/api/admin/questions").json()


def asked(client):
    return client.get("/api/placement/questions").json()


def test_an_added_question_is_asked_with_its_level(client, boss):
    before = asked(client)
    made = client.post("/api/admin/questions", json=BODY).json()
    assert made["prompt"] == "I ___ a student." and made["active"] is True and made["builtin"] is False
    after = asked(client)
    assert len(after) == len(before) + 1
    levels = [next(q["level"] for q in all_questions(client) if q["id"] == a["id"]) for a in after]
    assert levels == sorted(levels) and after[-1]["id"] != made["id"]  # with the other A1 ones, not after C1


def test_the_content_is_checked(client, boss):
    for over in ({"level": "Z9"}, {"prompt": " "}, {"options": ["a", "b", "c"]}, {"options": ["a", "A", "c", "d"]}, {"options": ["a", " ", "c", "d"]}, {"answer": 4}):
        assert client.post("/api/admin/questions", json={**BODY, **over}).status_code == 422, over


def test_an_edit_of_a_built_in_question_survives_the_seed(client, boss):
    first = all_questions(client)[0]
    assert first["builtin"] is True
    assert client.put(f"/api/admin/questions/{first['id']}", json=BODY).json()["prompt"] == "I ___ a student."
    other = all_questions(client)[1]
    client.patch(f"/api/admin/questions/{other['id']}", json={"active": False})
    seed()
    now = {q["id"]: q for q in all_questions(client)}
    assert now[first["id"]]["prompt"] == "I ___ a student." and now[other["id"]]["active"] is False
    assert client.put("/api/admin/questions/999999", json=BODY).status_code == 404


def test_a_hidden_question_is_not_asked_or_counted(client, boss):
    hidden = asked(client)[0]
    total = len(asked(client))
    client.patch(f"/api/admin/questions/{hidden['id']}", json={"active": False})
    assert hidden["id"] not in [q["id"] for q in asked(client)]
    r = client.post("/api/placement", json={"answers": [{"question_id": hidden["id"], "choice": 0}]})  # it was on their screen
    assert r.status_code == 200 and r.json()["total"] == total - 1 and r.json()["answered"] == 0


def test_delete_and_keep_at_least_one(client, boss):
    built_in = all_questions(client)[0]
    r = client.delete(f"/api/admin/questions/{built_in['id']}")
    assert r.status_code == 409 and r.json()["detail"] == "question_builtin"
    made = client.post("/api/admin/questions", json=BODY).json()
    for q in all_questions(client):
        if q["id"] != made["id"]:
            assert client.patch(f"/api/admin/questions/{q['id']}", json={"active": False}).status_code == 200
    for r in (client.delete(f"/api/admin/questions/{made['id']}"), client.patch(f"/api/admin/questions/{made['id']}", json={"active": False})):
        assert r.status_code == 409 and r.json()["detail"] == "last_question"
    client.patch(f"/api/admin/questions/{built_in['id']}", json={"active": True})
    assert client.delete(f"/api/admin/questions/{made['id']}").status_code == 204


def test_only_an_admin_may(client):
    assert client.get("/api/admin/questions").status_code == 403
    assert client.post("/api/admin/questions", json=BODY).status_code == 403
    assert client.delete("/api/admin/questions/1").status_code == 403
