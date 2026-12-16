"""Is the language model (through OpenRouter) working? Answers the status light next to the version.

Not configured (no OPENROUTER_API_KEY) is its own state. Otherwise the answer is how the last real call went when that was within
FRESH seconds, else a tiny probe call is made (one at a time), so the light does not cost a call each time a page opens.
"""

import threading
import time

from ..config import get_settings
from . import openrouter
from .openrouter import OpenRouter, OpenRouterError

FRESH = 120  # seconds a call's outcome still counts
_lock = threading.Lock()


def check() -> dict:
    s = get_settings()
    if not s.openrouter_api_key:
        return {"configured": False, "ok": False, "model": s.analysis_model, "detail": "no_key"}
    if time.time() - openrouter.last_call["at"] > FRESH or openrouter.last_call["ok"] is None:
        with _lock:  # several pages asking at once make one probe
            if time.time() - openrouter.last_call["at"] > FRESH or openrouter.last_call["ok"] is None:
                try:
                    OpenRouter(s.openrouter_api_key).chat(s.analysis_model, "Reply with the single word ok.", [("user", "ping")], max_tokens=8)
                except OpenRouterError:
                    pass  # recorded in openrouter.last_call
    return {"configured": True, "ok": bool(openrouter.last_call["ok"]), "model": s.analysis_model, "detail": openrouter.last_call["detail"]}
