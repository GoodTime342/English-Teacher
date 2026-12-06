"""The study buddy and picture frame a learner picks (settings `mascot`, `mascot_on`, `frame`)."""
import uuid
from datetime import timedelta

import pytest

from app.db import SessionLocal
from app.models import User, now
from app.schemas import FRAMES, MASCOTS


@pytest.fixture(autouse=True)
def premium(client):
    """Four buddies and the gold frame are Premium's (tests/test_limits.py covers that); here every learner has Premium so all of them can be picked."""
    me = client.get("/api/users/me").json()
    with SessionLocal() as db:
        db.get(User, uuid.UUID(me["id"])).premium_until = now() + timedelta(days=30)
        db.commit()


def settings(client):
    return client.get("/api/users/me").json()["settings"]


def patch(client, **kw):
    return client.patch("/api/users/me", json={"settings": kw})


def test_a_new_profile_has_the_default_buddy_and_no_frame_and_the_buddy_is_allowed_to_walk(client):
    s = settings(client)
    assert s["mascot"] == "pip" and s["frame"] == "" and s["mascot_on"] is True


@pytest.mark.parametrize("m", MASCOTS)
def test_every_buddy_can_be_picked(client, m):
    assert patch(client, mascot=m).json()["settings"]["mascot"] == m
    assert settings(client)["mascot"] == m


@pytest.mark.parametrize("f", FRAMES)
def test_every_frame_can_be_picked(client, f):
    assert patch(client, frame=f).json()["settings"]["frame"] == f


def test_empty_means_none_and_clears_the_choice(client):
    patch(client, mascot="pip", frame="leaf")
    r = patch(client, mascot="", frame="")
    assert r.status_code == 200 and r.json()["settings"]["mascot"] == "" and r.json()["settings"]["frame"] == ""


@pytest.mark.parametrize("bad", [{"mascot": "dragon"}, {"mascot": "PIP"}, {"mascot": 3}, {"frame": "silver"}, {"frame": True}, {"mascot_on": "yes"}, {"mascot_on": 1}])
def test_unknown_values_are_refused_and_change_nothing(client, bad):
    patch(client, mascot="olu", frame="sky")
    assert patch(client, **bad).status_code == 422
    s = settings(client)
    assert s["mascot"] == "olu" and s["frame"] == "sky" and s["mascot_on"] is True


def test_turning_the_buddy_off_keeps_which_one_it_was(client):
    patch(client, mascot="tilly")
    s = patch(client, mascot_on=False).json()["settings"]
    assert s["mascot_on"] is False and s["mascot"] == "tilly"
    assert patch(client, mascot_on=True).json()["settings"]["mascot"] == "tilly"


def test_the_buddys_nudges_are_on_until_turned_off(client):
    assert settings(client)["nudge_on"] is True
    s = patch(client, nudge_on=False).json()["settings"]
    assert s["nudge_on"] is False and s["mascot_on"] is True  # quiet, but still there
    assert patch(client, nudge_on=True).json()["settings"]["nudge_on"] is True
    assert patch(client, nudge_on="no").status_code == 422


def test_the_picks_do_not_disturb_the_other_settings_or_other_learners(client):
    patch(client, pace="Fast", mascot="fenn")
    s = settings(client)
    assert s["pace"] == "Fast" and s["fix_on"] is True and s["daily_goal_min"] == 10
    client.headers["X-Device-Id"] = "someone-else-0001"
    assert settings(client)["mascot"] == "pip"  # the default, not fenn
