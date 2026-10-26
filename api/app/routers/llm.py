from fastapi import APIRouter

from ..deps import CurrentUser
from ..services import llm_status

router = APIRouter(prefix="/llm", tags=["llm"])


@router.get("/status")
def status(user: CurrentUser):
    """`{configured, ok, model, detail}`: whether the language model is set up and whether it answered last time (detail: why not)."""
    return llm_status.check()
