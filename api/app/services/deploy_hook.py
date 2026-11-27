"""Ask Render to redeploy this service (a Render deploy hook), so a saved key takes effect from a clean start.

A deploy hook is a URL that can only start a deploy: it cannot read or change anything. It is still a secret (anyone holding it can trigger
deploys), so it is never returned, logged or put in an error. urllib is used on purpose: httpx logs every request URL.
"""
import logging
import threading
import time
import urllib.error
import urllib.request

from ..config import get_settings

log = logging.getLogger("talkwise.deploy")
COOLDOWN_S = 120  # saving twice in a row must not queue two deploys
_lock = threading.Lock()
_last = 0.0


def reset_for_tests() -> None:
    global _last
    _last = 0.0


def trigger() -> str:
    """"started", "cooldown" (one was started less than two minutes ago), "not_configured" or "failed"."""
    global _last
    url = get_settings().render_deploy_hook_url
    if not url:
        return "not_configured"
    with _lock:
        if time.monotonic() - _last < COOLDOWN_S and _last:
            return "cooldown"
        _last = time.monotonic()
    try:
        req = urllib.request.Request(url, method="POST", data=b"")
        with urllib.request.urlopen(req, timeout=10) as response:  # noqa: S310 (a fixed https URL from the environment)
            ok = 200 <= response.status < 300
    except (urllib.error.URLError, OSError, ValueError) as e:
        log.warning("Deploy hook failed: %s", type(e).__name__)
        with _lock:
            _last = 0.0  # a failed call does not start the cooldown
        return "failed"
    log.info("Deploy hook accepted: a redeploy has started")
    return "started" if ok else "failed"
