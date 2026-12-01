"""The app's day turns over at midnight in APP_TIMEZONE (Vietnam by default), not at midnight UTC (seven in the morning in Vietnam)."""
from datetime import date, datetime, timezone

import pytest

from app.config import get_settings
from app.routers import vocab
from app.services import clock
from tests.vocab.test_srs import enough_words, review


@pytest.fixture()
def zone(monkeypatch):
    def use(name: str):
        monkeypatch.setattr(get_settings(), "app_timezone", name)

    use("Asia/Ho_Chi_Minh")
    return use


def utc(*args) -> datetime:
    return datetime(*args, tzinfo=timezone.utc)


def test_a_moment_belongs_to_the_day_it_is_in_vietnam(zone):
    assert clock.local_date(utc(2026, 11, 30, 16, 59)) == date(2026, 11, 30)  # 23:59 in Vietnam
    assert clock.local_date(utc(2026, 11, 30, 17, 0)) == date(2026, 12, 1)  # midnight in Vietnam, still the 30th in UTC
    assert clock.local_date(datetime(2026, 11, 30, 17, 0)) == date(2026, 12, 1)  # a time without a zone is UTC, as the database gives it
    assert clock.today(utc(2026, 11, 30, 23, 0)) == date(2026, 12, 1)


def test_a_day_starts_at_midnight_in_vietnam(zone):
    assert clock.day_start(date(2026, 12, 1)) == utc(2026, 11, 30, 17, 0)


def test_the_zone_is_a_setting_and_a_wrong_name_falls_back_to_utc(zone):
    zone("UTC")
    assert clock.local_date(utc(2026, 11, 30, 23, 0)) == date(2026, 11, 30) and clock.day_start(date(2026, 12, 1)) == utc(2026, 12, 1)
    zone("Not/A_Zone")
    assert clock.local_date(utc(2026, 11, 30, 23, 0)) == date(2026, 11, 30)


def test_reviews_early_in_the_morning_count_for_that_morning_not_the_day_before(client, zone, monkeypatch):
    now = {"t": utc(2026, 11, 30, 23, 0)}  # 06:00 on 1 December in Vietnam
    monkeypatch.setattr(vocab, "_now", lambda: now["t"])
    ids = [w["id"] for w in enough_words(client)]
    review(client, ids[0], "good")
    p = client.get("/api/vocab/progress").json()
    assert p["today"] == 1 and p["week"][-1]["date"] == "2026-12-01" and p["week"][-1]["reviews"] == 1
    now["t"] = utc(2026, 12, 1, 1, 0)  # 08:00 the same morning in Vietnam (a new day in UTC)
    review(client, ids[1], "good")
    p = client.get("/api/vocab/progress").json()
    assert p["today"] == 2 and p["week"][-1]["date"] == "2026-12-01"  # one day, not one review each on two days
