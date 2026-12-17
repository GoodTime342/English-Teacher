"""Idempotent starter data: scenarios, placement questions, a few vocabulary words.

Run from api/:  uv run python -m scripts.seed
"""

from sqlalchemy import select

from app.db import SessionLocal
from app.models import PlacementQuestion, Scenario, VocabWord
from app.seed_data import PLACEMENT_QUESTIONS, SCENARIOS, VOCAB


def seed() -> dict[str, int]:
    with SessionLocal() as db:
        for s in SCENARIOS:
            row = db.get(Scenario, s["id"])
            if row is None:
                db.add(Scenario(**s, source="seed"))
            elif row.source == "seed":  # never overwrite imported or edited scenarios
                for k, v in s.items():
                    setattr(row, k, v)
        for q in PLACEMENT_QUESTIONS:
            row = db.scalar(select(PlacementQuestion).where(PlacementQuestion.position == q["position"]))
            if row is None:
                db.add(PlacementQuestion(**q))
            elif row.source == "seed":  # never overwrite an admin's question
                for k, v in q.items():
                    setattr(row, k, v)
        for w in VOCAB:
            row = db.scalar(select(VocabWord).where(VocabWord.user_id.is_(None), VocabWord.word == w["word"], VocabWord.pos == w["pos"]))
            if row is None:
                db.add(VocabWord(**w))
        db.commit()
        return {"scenarios": len(SCENARIOS), "questions": len(PLACEMENT_QUESTIONS), "vocab": len(VOCAB)}


if __name__ == "__main__":
    print(seed())
