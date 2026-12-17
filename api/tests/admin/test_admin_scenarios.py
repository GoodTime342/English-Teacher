"""An admin looking after the practice scenarios: add, edit, hide and delete, and what learners and the seed see of it."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Scenario, Session
from app.seed_data import SCENARIOS
from scripts.seed import seed
from tests.admin.test_admin import boss  # noqa: F401  (the fixture of the admin tests)

BODY = {"title": "  Lost luggage ", "level": "B1", "minutes": 8, "description": "Report a lost bag.", "goal": "Describe your bag.",
        "opener": "Hello, how can I help?", "targets": [" suitcase ", "flight"], "replies": [], "title_vi": "", "description_vi": "", "goal_vi": ""}


def add(client, **over):
    r = client.post("/api/admin/scenarios", json={**BODY, **over})
    assert r.status_code == 201, r.text
    return r.json()


def listed(client):
    return [s["id"] for s in client.get("/api/scenarios").json()]


def practise(client, scenario_id):
    return client.post("/api/sessions", json={"scenario_id": scenario_id})


def test_add_a_scenario_that_learners_can_practise(client, boss):
    made = add(client)
    assert made["id"] == "lost-luggage" and made["title"] == "Lost luggage" and made["targets"] == ["suitcase", "flight"]
    assert made["active"] is True and made["builtin"] is False and made["sessions"] == 0 and made["i18n"] is None
    assert add(client)["id"] == "lost-luggage-2"
    assert "lost-luggage" in listed(client) and practise(client, "lost-luggage").status_code == 201
    log = client.get("/api/admin/log").json()["items"]
    assert [(i["action"], i["detail"]) for i in log][:2] == [("scenario_add", "lost-luggage-2"), ("scenario_add", "lost-luggage")]


def test_the_content_is_checked(client, boss):
    for over in ({"title": "  "}, {"level": "Z9"}, {"minutes": 1}, {"targets": []}, {"targets": [" "]}, {"opener": ""}):
        assert client.post("/api/admin/scenarios", json={**BODY, **over}).status_code == 422, over


def test_an_edit_of_a_built_in_scenario_survives_the_seed(client, boss):
    seed()
    first = next(s for s in client.get("/api/admin/scenarios").json() if s["id"] == "cafe")
    assert first["builtin"] is True and first["replies"]
    r = client.put("/api/admin/scenarios/cafe", json={**BODY, "title": "Coffee shop", "title_vi": "Quán cà phê"})
    assert r.status_code == 200 and r.json()["i18n"]["vi"]["title"] == "Quán cà phê"
    client.patch("/api/admin/scenarios/intro", json={"active": False})
    seed()
    assert client.get("/api/scenarios/cafe").json()["title"] == "Coffee shop"
    assert client.get("/api/scenarios/intro").status_code == 404 and "intro" not in listed(client)
    assert client.put("/api/admin/scenarios/nope", json=BODY).status_code == 404


def test_hide_and_show(client, boss):
    add(client)
    assert client.patch("/api/admin/scenarios/lost-luggage", json={"active": False}).json()["active"] is False
    assert "lost-luggage" not in listed(client) and practise(client, "lost-luggage").status_code == 404
    assert "lost-luggage" in [s["id"] for s in client.get("/api/admin/scenarios").json()]
    assert client.patch("/api/admin/scenarios/lost-luggage", json={"active": True}).json()["active"] is True
    assert "lost-luggage" in listed(client)


def test_delete_only_what_nobody_used_and_is_not_built_in(client, boss):
    seed()
    r = client.delete(f"/api/admin/scenarios/{SCENARIOS[0]['id']}")
    assert r.status_code == 409 and r.json()["detail"] == "scenario_builtin"
    add(client)
    add(client, title="Spare one")
    assert practise(client, "lost-luggage").status_code == 201
    r = client.delete("/api/admin/scenarios/lost-luggage")
    assert r.status_code == 409 and r.json()["detail"] == "scenario_in_use"
    assert client.delete("/api/admin/scenarios/spare-one").status_code == 204
    with SessionLocal() as db:
        assert db.get(Scenario, "spare-one") is None and db.scalars(select(Session)).unique().first() is not None


def test_a_hidden_scenario_leaves_the_learning_path(client, boss):
    seed()
    client.patch("/api/users/me", json={"level": "B1"})
    path = client.put("/api/path", json={"target_level": "B2", "minutes": 30}).json()["path"]
    chosen = next(t for t in path["today"] if t["kind"] == "speak")["scenario_id"]
    client.patch(f"/api/admin/scenarios/{chosen}", json={"active": False})
    path = client.get("/api/path").json()["path"]
    assert next(t for t in path["today"] if t["kind"] == "speak")["scenario_id"] != chosen
    assert chosen not in [s["id"] for st in path["stages"] for s in st["scenarios"]]


def test_only_an_admin_may(client):
    assert client.get("/api/admin/scenarios").status_code == 403
    assert client.post("/api/admin/scenarios", json=BODY).status_code == 403
    assert client.delete("/api/admin/scenarios/cafe").status_code == 403
