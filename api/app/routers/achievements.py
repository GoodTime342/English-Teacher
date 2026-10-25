from fastapi import APIRouter

from ..deps import CurrentUser, DbDep
from ..services import badges

router = APIRouter(tags=["achievements"])


@router.get("/achievements")
def achievements(user: CurrentUser, db: DbDep):
    """XP, streaks, the practice calendar and badges. Also awards any badge earned since the last visit."""
    new = badges.award(db, user)
    db.commit()
    return {**badges.snapshot(db, user), "new_badges": new}
