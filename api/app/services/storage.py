"""Where word pictures live: Cloudflare R2 (an S3 compatible bucket), or memory for local development.

The database keeps only a key such as "words/<user id>/<random>.webp". The browser uploads the picture straight to the
bucket with a short lived signed link, so the file never passes through this server.
"""
import uuid
from functools import lru_cache
from typing import Protocol

from ..config import Settings, get_settings

ALLOWED_TYPES = {"image/webp": "webp", "image/jpeg": "jpg", "image/png": "png"}
MAX_IMAGE_BYTES = 150_000  # the page shrinks pictures to about 30 KB; this only stops abuse
MAX_AVATAR_BYTES = 2_000_000  # a profile picture is kept sharp (up to 1024 px, about 100 to 600 KB); the page stays under 1.5 MB
UPLOAD_SECONDS = 300
VIEW_SECONDS = 6 * 3600


class Storage(Protocol):
    def upload(self, key: str, content_type: str) -> dict:
        """What the browser needs to send the file: {url, headers}."""

    def head(self, key: str) -> tuple[int, str] | None:
        """(size in bytes, content type) of a stored file, or None when it is not there."""

    def put(self, key: str, data: bytes, content_type: str) -> None:
        """Store a file from the server itself (a picture it downloaded), not through the browser."""

    def get(self, key: str) -> bytes | None:
        """The bytes of a stored file, or None when it is not there (the server reads a teacher's voice clip this way)."""

    def view_url(self, key: str) -> str: ...

    def delete(self, key: str) -> None: ...


def new_key(user_id: uuid.UUID, content_type: str, folder: str = "words") -> str:
    """A name for a file in a learner's own folder: words/<id>/... for word pictures, avatars/<id>/... for the profile picture."""
    return f"{folder}/{user_id}/{uuid.uuid4().hex}.{ALLOWED_TYPES[content_type]}"


def new_shared_key() -> str:
    """A name for a picture that belongs to a word of the shared list, not to any learner."""
    return f"words/shared/{uuid.uuid4().hex}.webp"


def owns_key(user_id: uuid.UUID, key: str, folder: str = "words") -> bool:
    """A learner may only attach pictures from their own folder in the right place (`<folder>/<their id>/<name>`)."""
    prefix = f"{folder}/{user_id}/"
    return key.startswith(prefix) and "/" not in key[len(prefix):] and ".." not in key


def max_bytes(folder: str) -> int:
    """The largest file a learner may upload to a folder: profile pictures are bigger than word pictures."""
    return MAX_AVATAR_BYTES if folder in ("avatars", "feedback") else MAX_IMAGE_BYTES  # a screenshot must stay readable


def verify_upload(storage: "Storage", user_id: uuid.UUID, key: str, folder: str) -> str | None:
    """Is `key` a small picture the learner really uploaded to their own folder? None if so, else the reason (image_invalid or
    image_too_big); a file that is not what was announced is deleted."""
    if not owns_key(user_id, key, folder):
        return "image_invalid"
    found = storage.head(key)
    if found is None:
        return "image_invalid"
    size, content_type = found
    if content_type not in ALLOWED_TYPES or size > max_bytes(folder):
        storage.delete(key)
        return "image_too_big" if content_type in ALLOWED_TYPES else "image_invalid"
    return None


class R2Storage:
    def __init__(self, s: Settings):
        import boto3
        from botocore.config import Config

        self.bucket = s.r2_bucket
        self.public = (s.r2_public_url or "").rstrip("/")
        self.client = boto3.client(
            "s3",
            endpoint_url=f"https://{s.r2_account_id}.r2.cloudflarestorage.com",
            aws_access_key_id=s.r2_access_key_id,
            aws_secret_access_key=s.r2_secret_access_key,
            region_name="auto",
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}, retries={"max_attempts": 2}, connect_timeout=5, read_timeout=10),
        )

    def upload(self, key: str, content_type: str) -> dict:
        url = self.client.generate_presigned_url("put_object", Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type}, ExpiresIn=UPLOAD_SECONDS)
        return {"url": url, "headers": {"Content-Type": content_type}}

    def head(self, key: str) -> tuple[int, str] | None:
        from botocore.exceptions import ClientError

        try:
            r = self.client.head_object(Bucket=self.bucket, Key=key)
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                return None
            raise
        return r["ContentLength"], r.get("ContentType", "")

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)

    def get(self, key: str) -> bytes | None:
        from botocore.exceptions import ClientError

        try:
            return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
                return None
            raise

    def view_url(self, key: str) -> str:
        if self.public:
            return f"{self.public}/{key}"
        return self.client.generate_presigned_url("get_object", Params={"Bucket": self.bucket, "Key": key}, ExpiresIn=VIEW_SECONDS)

    def delete(self, key: str) -> None:
        try:
            self.client.delete_object(Bucket=self.bucket, Key=key)
        except Exception:  # a picture left behind is harmless; failing to delete a word because of it is not
            pass


class MemoryStorage:
    """For running the app locally without Cloudflare: files live in this process and are served by routers/dev_uploads.py."""

    def __init__(self):
        self.files: dict[str, tuple[bytes, str]] = {}

    def upload(self, key: str, content_type: str) -> dict:
        return {"url": f"/api/dev-uploads/{key}", "headers": {"Content-Type": content_type}}

    def head(self, key: str) -> tuple[int, str] | None:
        f = self.files.get(key)
        return (len(f[0]), f[1]) if f else None

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.files[key] = (data, content_type)

    def get(self, key: str) -> bytes | None:
        f = self.files.get(key)
        return f[0] if f else None

    def view_url(self, key: str) -> str:
        return f"/api/dev-uploads/{key}"

    def delete(self, key: str) -> None:
        self.files.pop(key, None)


_override: Storage | None | bool = False  # tests put a fake here


def set_storage(storage: Storage | None | bool) -> None:
    global _override
    _override = storage
    _build.cache_clear()


@lru_cache
def _build() -> Storage | None:
    s = get_settings()
    mode = s.image_storage.lower()
    if mode == "memory":
        return MemoryStorage()
    if mode in ("auto", "r2") and all((s.r2_account_id, s.r2_access_key_id, s.r2_secret_access_key, s.r2_bucket)):
        return R2Storage(s)
    return None


def get_storage() -> Storage | None:
    """The configured storage, or None when pictures are off."""
    return _build() if _override is False else _override  # type: ignore[return-value]
