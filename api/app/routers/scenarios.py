from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import select

from ..deps import DbDep
from ..models import Scenario
from ..schemas import scenario_out
from ..services.levels import LEVELS

router = APIRouter(prefix="/scenarios", tags=["scenarios"])


@router.get("")
def list_scenarios(db: DbDep, level: str | None = Query(None)):
    if level is not None and level not in LEVELS:
        raise HTTPException(422, f"level must be one of {LEVELS}")
    q = select(Scenario).where(Scenario.active.is_(True))
    if level:
        q = q.where(Scenario.level == level)
    rows = db.scalars(q).all()
    return [scenario_out(s) for s in sorted(rows, key=lambda s: (LEVELS.index(s.level), s.title))]


@router.get("/{scenario_id}")
def get_scenario(scenario_id: str, db: DbDep):
    """Public: the Pipecat bot reads a scenario's opener, goal, targets and level from here."""
    s = db.get(Scenario, scenario_id)
    if s is None or not s.active:
        raise HTTPException(404, "Scenario not found")
    return scenario_out(s)
