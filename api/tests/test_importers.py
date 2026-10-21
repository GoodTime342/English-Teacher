import json
from types import SimpleNamespace

import pytest

from app.db import SessionLocal
from app.models import Scenario
from scripts import dialogs
from scripts.dialogs import Draft, detokenize, draft_one

GOOD = {"id": "buying-a-ticket", "title": "Buying a train ticket", "level": "A2", "minutes": 6, "description": "Buy a ticket at a station.", "goal": "Get a return ticket to the city.", "opener": "Hello! Where would you like to travel today?", "targets": ["return", "platform", "single", "ticket"]}


def test_detokenize():
    assert detokenize("Say , Jim , how about it ? I don ' t think so .") == "Say, Jim, how about it? I don't think so."
    assert detokenize("It ’ s fine !") == "It’s fine!"


def test_draft_validation():
    assert Draft.model_validate(GOOD).level == "A2"
    with pytest.raises(ValueError):
        Draft.model_validate({**GOOD, "level": "Z1"})
    with pytest.raises(ValueError):
        Draft.model_validate({**GOOD, "id": "Bad Slug"})
    with pytest.raises(ValueError):
        Draft.model_validate({**GOOD, "targets": ["only", "two"]})


def test_draft_one_parses_llm_reply():
    reply = "Here you go:\n" + json.dumps(GOOD)
    fake = SimpleNamespace(messages=SimpleNamespace(create=lambda **kw: SimpleNamespace(content=[SimpleNamespace(type="text", text=reply)])))
    assert draft_one(fake, "m", ["hi", "hello", "x", "y", "z", "w"]).id == "buying-a-ticket"


def test_approve_only_approved_and_never_overwrites_seed(client, tmp_path, monkeypatch):
    review = tmp_path / "review.json"
    items = [
        {**GOOD, "approved": True, "sample": []},
        {**GOOD, "id": "not-approved", "approved": False, "sample": []},
        {**GOOD, "id": "cafe", "title": "Hijack", "approved": True, "sample": []},
    ]
    review.write_text(json.dumps(items))
    monkeypatch.setattr(dialogs, "REVIEW_FILE", review)
    assert dialogs.cmd_approve(all_=False) == {"added": 1, "skipped": 1}
    with SessionLocal() as db:
        assert db.get(Scenario, "buying-a-ticket").source == "dailydialog"
        assert db.get(Scenario, "not-approved") is None
        assert db.get(Scenario, "cafe").title == "Ordering at a café"
