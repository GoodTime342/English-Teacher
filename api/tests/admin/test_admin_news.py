"""An admin hiding a news article from learners."""
from datetime import datetime, timezone

from app.db import SessionLocal
from app.models import NewsArticle
from tests.admin.test_admin import boss  # noqa: F401  (the fixture of the admin tests)


def article(title="A calm story", url="https://example.com/1", **over):
    with SessionLocal() as db:
        a = NewsArticle(**{"url": url, "source": "nasa", "kind": "full", "topic": "science", "title": title, "published_at": datetime.now(timezone.utc),
                           "summary": "s", "body": ["p"], "level": "B1", "vocab": [], **over})
        db.add(a)
        db.commit()
        return a.id


def seen(client):
    return [a["id"] for a in client.get("/api/news", params={"topics": "all"}).json()["items"]]


def test_a_hidden_article_is_gone_for_learners_and_can_come_back(client, boss, monkeypatch):
    from app.services import news

    monkeypatch.setattr(news, "ensure_fresh", lambda db: False)
    monkeypatch.setattr(news, "ensure_translations", lambda db: None)
    aid = article()
    other = article("Another", "https://example.com/2")
    assert set(seen(client)) == {aid, other}
    assert client.patch(f"/api/admin/news/{aid}", json={"hidden": True}).json()["hidden"] is True
    assert seen(client) == [other]
    assert client.get(f"/api/news/{aid}").status_code == 404 and client.post(f"/api/news/{aid}/translate").status_code == 404
    listed = lambda **p: [a["id"] for a in client.get("/api/admin/news", params=p).json()["items"]]  # noqa: E731
    assert listed(show="hidden") == [aid] and listed(show="shown") == [other] and listed(q="CALM") == [aid] and listed(q="%") == []
    client.patch(f"/api/admin/news/{aid}", json={"hidden": False})
    assert set(seen(client)) == {aid, other}
    assert [i["action"] for i in client.get("/api/admin/log").json()["items"]][:2] == ["news_show", "news_hide"]
    assert client.patch("/api/admin/news/999999", json={"hidden": True}).status_code == 404


def test_only_an_admin_may(client):
    assert client.get("/api/admin/news").status_code == 403
    assert client.patch("/api/admin/news/1", json={"hidden": True}).status_code == 403
