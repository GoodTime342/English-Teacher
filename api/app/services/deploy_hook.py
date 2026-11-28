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


def _hook_url() -> str:
    """The hook as set in Render, without the spaces or quotes a copy and paste can bring along."""
    return (get_settings().render_deploy_hook_url or "").strip().strip("'\"").strip()


def trigger() -> str:
    """"started", "cooldown" (one was started less than two minutes ago), "not_configured", "rejected" (Render answered but refused: the hook
    URL is wrong, was regenerated, or the service is suspended) or "failed" (Render could not be reached). The log says which, with Render's
    status code, never the URL."""
    global _last
    url = _hook_url()
    if not url:
        return "not_configured"
    if not url.startswith("https://"):
        log.warning("Deploy hook not called: RENDER_DEPLOY_HOOK_URL does not start with https://")
        return "rejected"
    with _lock:
        if time.monotonic() - _last < COOLDOWN_S and _last:
            return "cooldown"
        _last = time.monotonic()
    result = "failed"
    try:
        req = urllib.request.Request(url, method="POST", data=b"")
        with urllib.request.urlopen(req, timeout=10) as response:  # noqa: S310 (a fixed https URL from the environment)
            status = response.status
        if 200 <= status < 300:
            log.info("Deploy hook accepted (HTTP %s): a redeploy has started", status)
            return "started"
        log.warning("Deploy hook answered HTTP %s", status)
        result = "rejected" if 400 <= status < 500 else "failed"
    except urllib.error.HTTPError as e:  # before URLError, which it extends
        log.warning("Deploy hook refused by Render: HTTP %s (a wrong or regenerated hook URL, or a suspended service)", e.code)
        result = "rejected" if 400 <= e.code < 500 else "failed"
    except (urllib.error.URLError, OSError, ValueError) as e:
        log.warning("Deploy hook could not reach Render: %s", type(e).__name__)
    with _lock:
        _last = 0.0  # a call that did not start a deploy does not start the cooldown
    return result
