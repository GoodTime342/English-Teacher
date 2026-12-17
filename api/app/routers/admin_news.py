"""The news on the admin page: find an article and hide it from learners, or show it again. Admin only.

Articles are hidden, not deleted: a deleted one would come back with the next reading of its feed. Old ones still go after KEEP_DAYS like any
other (services/news.py). Every change is written to the admin log.
"""
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select

from ..deps import AdminUser, DbDep
from ..models import AdminAction, NewsArticle
from ..services import news_feeds

router = APIRouter(prefix="/admin/news", tags=["admin"])


class HiddenIn(BaseModel):
    hidden: bool


def _row(a: NewsArticle) -> dict:
    src = news_feeds.SOURCE_NAMES.get(a.source)
    return {"id": a.id, "title": a.title, "summary": a.summary, "source_name": src.name if src else a.source, "url": a.url,
            "level": a.level, "published_at": a.published_at.isoformat(), "hidden": a.hidden}


@router.get("")
def articles(_: AdminUser, db: DbDep, show: Literal["all", "shown", "hidden"] = "all", q: str = Query("", max_length=100),
             limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0)):
    """The articles, newest first; `q` finds by part of the title. Those without their whole text, which learners are not listed, are left out."""
    query = select(NewsArticle).where((NewsArticle.kind == "full") | NewsArticle.full_at.is_not(None) | NewsArticle.hidden.is_(True))
    if show != "all":
        query = query.where(NewsArticle.hidden.is_(show == "hidden"))
    needle = q.strip().lower()
    if needle:
        query = query.where(func.lower(NewsArticle.title).contains(needle, autoescape=True))
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    rows = db.scalars(query.order_by(NewsArticle.published_at.desc(), NewsArticle.id.desc()).limit(limit).offset(offset)).all()
    return {"total": total, "items": [_row(a) for a in rows]}


@router.patch("/{article_id}")
def set_hidden(article_id: int, body: HiddenIn, admin: AdminUser, db: DbDep):
    a = db.get(NewsArticle, article_id)
    if a is None:
        raise HTTPException(404, "not_found")
    if a.hidden != body.hidden:
        a.hidden = body.hidden
        db.add(AdminAction(admin_ref=str(admin.id)[:8], action="news_hide" if body.hidden else "news_show", target_ref=str(a.id)[:8], detail=a.title[:80]))
        db.commit()
    return _row(a)
