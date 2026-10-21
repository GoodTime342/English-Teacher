from pathlib import Path

import httpx

CACHE = Path(__file__).resolve().parent.parent / "data" / "cache"


def download(url: str, name: str) -> Path:
    """Download once into data/cache and reuse afterwards."""
    CACHE.mkdir(parents=True, exist_ok=True)
    dest = CACHE / name
    if not dest.exists():
        with httpx.stream("GET", url, follow_redirects=True, timeout=120) as r:
            r.raise_for_status()
            with open(dest, "wb") as f:
                for chunk in r.iter_bytes():
                    f.write(chunk)
    return dest
