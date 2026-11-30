"""Local stand in for the image bucket, used only when IMAGE_STORAGE=memory (see services/storage.py).

The browser PUTs the picture here instead of to Cloudflare, and the page fetches it back from here. In any other mode
these routes answer 404, so they do nothing on the deployed app.
"""
from fastapi import APIRouter, HTTPException, Request, Response

from ..services.storage import ALLOWED_TYPES, MAX_AVATAR_BYTES, MAX_IMAGE_BYTES, MemoryStorage, get_storage

router = APIRouter(prefix="/dev-uploads", tags=["dev"])


def _memory() -> MemoryStorage:
    storage = get_storage()
    if not isinstance(storage, MemoryStorage):
        raise HTTPException(404, "Not found")
    return storage


@router.put("/{name:path}", status_code=200)
async def put(name: str, request: Request):
    storage = _memory()
    content_type = request.headers.get("content-type", "")
    body = await request.body()
    if content_type not in ALLOWED_TYPES or len(body) > max(MAX_IMAGE_BYTES * 4, MAX_AVATAR_BYTES):  # the size check that counts is made when the picture is attached
        raise HTTPException(422, "image_invalid")
    storage.files[name] = (body, content_type)
    return {"ok": True}


@router.get("/{name:path}")
def get(name: str):
    file = _memory().files.get(name)
    if file is None:
        raise HTTPException(404, "Not found")
    return Response(file[0], media_type=file[1], headers={"Cache-Control": "private, max-age=3600"})
