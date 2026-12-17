"""An admin looking after the teachers' profiles: add, edit, publish, take back and delete, within what English Tutor can read."""
import uuid

from app.db import SessionLocal
from app.models import Session, TeacherPersona, User
from tests.admin.test_admin import boss  # noqa: F401  (the fixture of the admin tests)

ADDRESS = {band: {"teacher": "cô", "learner": "em"} for band in ("under_18", "adult", "senior", "unknown")}
BODY = {"name": " Đào ", "gender": "female", "age_band": "adult", "personality": "Calm.", "description_vi": "", "address": ADDRESS,
        "switch_greeting": "Chào {learner}, {teacher} là {name}.", "fillers": {"silence": ["a", "b", "c"], "next_step": []}}


def add(client, **over):
    r = client.post("/api/admin/personas", json={**BODY, **over})
    assert r.status_code == 201, r.text
    return r.json()


def me(client):
    return uuid.UUID(client.get("/api/users/me").json()["id"])


def pick(user_id, teacher_id):
    with SessionLocal() as db:
        db.get(User, user_id).persona_id = teacher_id
        db.commit()


def test_add_a_draft_then_publish_and_edit(client, boss):
    made = add(client)
    assert made["id"] == "dao" and made["name"] == "Đào" and made["status"] == "draft" and made["added_here"] is True
    assert made["fillers"] == {"silence": ["a", "b", "c"]}  # a kind with no lines is left out
    assert add(client)["id"] == "dao-2"
    assert client.patch("/api/admin/personas/dao", json={"status": "published"}).json()["status"] == "published"
    assert client.put("/api/admin/personas/dao", json={**BODY, "name": "Mai"}).json()["name"] == "Mai"
    with SessionLocal() as db:
        t = db.get(TeacherPersona, "dao")
        assert t.version == 2 and t.reviewed_by.startswith("admin:")
    assert client.put("/api/admin/personas/nobody", json=BODY).status_code == 404


def test_what_english_tutor_cannot_read_is_refused(client, boss):
    for over in ({"gender": "x"}, {"age_band": "child"}, {"address": {"adult": {"teacher": "a", "learner": "b"}}},
                 {"switch_greeting": "Hi {you}"}, {"switch_greeting": "Hi {"}, {"fillers": {"silence": ["a"]}}, {"fillers": {"other": ["a", "b", "c"]}},
                 {"fillers": {"silence": ["a", "b", "{x}"]}}, {"personality": " "}):
        assert client.post("/api/admin/personas", json={**BODY, **over}).status_code == 422, over


def test_taking_a_teacher_back_frees_the_learners_who_picked_them(client, boss):
    add(client)
    client.patch("/api/admin/personas/dao", json={"status": "published"})
    pick(me(client), "dao")
    r = client.patch("/api/admin/personas/dao", json={"status": "draft"})
    assert r.json()["status"] == "draft" and r.json()["learners"] == 0
    with SessionLocal() as db:
        assert db.get(User, me(client)).persona_id is None


def test_the_default_teacher_stays(client, boss, monkeypatch):
    from app.config import get_settings

    add(client)
    monkeypatch.setattr(get_settings(), "english_tutor_default_persona", "dao")
    client.patch("/api/admin/personas/dao", json={"status": "published"})
    for r in (client.patch("/api/admin/personas/dao", json={"status": "draft"}), client.delete("/api/admin/personas/dao")):
        assert r.status_code == 409 and r.json()["detail"] == "teacher_default"


def test_delete_only_an_unused_teacher_added_here(client, boss):
    with SessionLocal() as db:
        db.add(TeacherPersona(id="seeded", name="S", gender="male", age_band="adult", personality="p", address=ADDRESS, switch_greeting="hi", fillers={}, status="draft"))
        db.commit()
    r = client.delete("/api/admin/personas/seeded")
    assert r.status_code == 409 and r.json()["detail"] == "teacher_builtin"
    add(client)
    add(client, name="Used")
    with SessionLocal() as db:
        db.add(Session(user_id=me(client), persona_id="used"))
        db.commit()
    r = client.delete("/api/admin/personas/used")
    assert r.status_code == 409 and r.json()["detail"] == "teacher_in_use"
    assert client.delete("/api/admin/personas/dao").status_code == 204
    assert [t["id"] for t in client.get("/api/admin/personas").json()] == ["seeded", "used"]


def test_only_an_admin_may(client):
    assert client.get("/api/admin/personas").status_code == 403
    assert client.post("/api/admin/personas", json=BODY).status_code == 403
    assert client.delete("/api/admin/personas/lan").status_code == 403
