"""Downloading a picture from a web address chosen by a learner, and turning it into a small WebP.

The address comes from the browser, so the server must not be tricked into fetching things on its own network: only http
and https on the usual ports, the name is resolved first and every address it resolves to must be public, the connection
goes to that checked address (not to a second lookup), redirects are followed by hand and checked at every step, and the
size, time and kind of file are limited. IMAGE_FETCH_ALLOW_PRIVATE lifts the address check, for local testing only.
"""
import ipaddress
import socket
from io import BytesIO
from urllib.parse import urljoin, urlsplit

import httpx
from PIL import Image, ImageOps

from .storage import MAX_IMAGE_BYTES

MAX_DOWNLOAD = 8_000_000  # what is read of the original
MAX_PIXELS = 50_000_000  # a picture bigger than this is not decoded (a "decompression bomb")
MAX_HOPS = 4
SIDE = 480
QUALITIES = (82, 70, 55, 40)


class FetchError(Exception):
    """code: fetch_blocked, fetch_failed, fetch_not_image or fetch_too_big."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def public_address(host: str, port: int, allow_private: bool = False, resolve=socket.getaddrinfo) -> str:
    """The address to connect to for `host`: its first public one. Refuses a name with any non-public address."""
    try:
        infos = resolve(host, port, type=socket.SOCK_STREAM)
    except OSError:
        raise FetchError("fetch_failed")
    addresses = [ipaddress.ip_address(i[4][0].split("%")[0]) for i in infos]
    if not addresses:
        raise FetchError("fetch_failed")
    if not allow_private and not all(a.is_global for a in addresses):
        raise FetchError("fetch_blocked")
    return str(addresses[0])


def download(url: str, *, allow_private: bool = False, transport: httpx.BaseTransport | None = None, resolve=socket.getaddrinfo) -> bytes:
    """The bytes of the picture at `url`. Raises FetchError."""
    for _hop in range(MAX_HOPS + 1):
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise FetchError("fetch_blocked")
        port = parts.port or (443 if parts.scheme == "https" else 80)
        if not allow_private and port not in (80, 443):
            raise FetchError("fetch_blocked")
        ip = public_address(parts.hostname, port, allow_private, resolve)
        target = f"{parts.scheme}://{f'[{ip}]' if ':' in ip else ip}:{port}{parts.path or '/'}" + (f"?{parts.query}" if parts.query else "")
        headers = {"Host": parts.netloc.rsplit("@", 1)[-1], "User-Agent": "Mozilla/5.0 (compatible; TalkwisePictureFetch/1.0)", "Accept": "image/*"}
        try:
            with httpx.Client(transport=transport, timeout=httpx.Timeout(10, connect=5), follow_redirects=False) as client:
                with client.stream("GET", target, headers=headers, extensions={"sni_hostname": parts.hostname}) as r:
                    if r.status_code in (301, 302, 303, 307, 308) and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        continue
                    if r.status_code != 200:
                        raise FetchError("fetch_failed")
                    if not r.headers.get("content-type", "").lower().startswith("image/") or "svg" in r.headers.get("content-type", "").lower():
                        raise FetchError("fetch_not_image")
                    try:
                        declared = int(r.headers.get("content-length") or 0)
                    except ValueError:
                        declared = 0  # a header that is not a number says nothing; the size is counted while reading
                    if declared > MAX_DOWNLOAD:
                        raise FetchError("fetch_too_big")
                    data = bytearray()
                    for chunk in r.iter_bytes():
                        data += chunk
                        if len(data) > MAX_DOWNLOAD:
                            raise FetchError("fetch_too_big")
                    return bytes(data)
        except httpx.HTTPError:
            raise FetchError("fetch_failed")
    raise FetchError("fetch_failed")  # too many redirects


def to_webp(data: bytes) -> bytes:
    """Shrink to at most 480 px and write a WebP of at most MAX_IMAGE_BYTES. Raises FetchError('fetch_not_image') for
    anything Pillow cannot read as a picture."""
    try:
        with Image.open(BytesIO(data)) as probe:
            if probe.width * probe.height > MAX_PIXELS:
                raise FetchError("fetch_too_big")
            probe.draft("RGB", (SIDE * 2, SIDE * 2))  # lets JPEG decode at a lower size
            image = ImageOps.exif_transpose(probe)
            if image.mode in ("RGBA", "LA", "P"):
                rgba = image.convert("RGBA")
                flat = Image.new("RGB", rgba.size, "white")  # transparent areas become white
                flat.paste(rgba, mask=rgba.getchannel("A"))
                image = flat
            else:
                image = image.convert("RGB")
    except FetchError:
        raise
    except Exception:
        raise FetchError("fetch_not_image")
    side = SIDE
    for _round in range(3):
        small = image.copy()
        small.thumbnail((side, side))
        for q in QUALITIES:
            out = BytesIO()
            small.save(out, "WEBP", quality=q)
            if out.tell() <= MAX_IMAGE_BYTES:
                return out.getvalue()
        side = int(side * 0.75)
    raise FetchError("fetch_too_big")
