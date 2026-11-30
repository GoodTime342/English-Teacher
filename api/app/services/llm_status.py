"""Is Gemini working? Answers the status light next to the version.

Not configured (no GEMINI_API_KEY) is its own state. Otherwise the answer is how the last real call went when that was within
FRESH seconds, else a tiny probe call is made (one at a time), so the light does not cost a call each time a page opens.
"""

import threading
import time

from ..config import get_settings
from . import gemini
from .gemini import Gemini, GeminiError

FRESH = 120  # seconds a call's outcome still counts
_lock = threading.Lock()


def check() -> dict:
    s = get_settings()
    if not s.gemini_api_key:
        return {"configured": False, "ok": False, "model": s.analysis_model, "detail": "no_key"}
    if time.time() - gemini.last_call["at"] > FRESH or gemini.last_call["ok"] is None:
        with _lock:  # several pages asking at once make one probe
            if time.time() - gemini.last_call["at"] > FRESH or gemini.last_call["ok"] is None:
                try:
                    Gemini(s.gemini_api_key).chat(s.analysis_model, "Reply with the single word ok.", [("user", "ping")], max_tokens=8)
                except GeminiError:
                    pass  # recorded in gemini.last_call
    return {"configured": True, "ok": bool(gemini.last_call["ok"]), "model": s.analysis_model, "detail": gemini.last_call["detail"]}
