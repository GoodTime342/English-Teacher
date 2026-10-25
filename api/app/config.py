from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Postgres (Neon) connection string. Local dev falls back to SQLite.
    database_url: str = "sqlite:///./talkwise.db"
    cors_origins: str = "http://localhost:5173,http://localhost:5174"
    # Optional: without a key, session analysis falls back to simple heuristics.
    anthropic_api_key: str | None = None
    analysis_model: str = "claude-sonnet-5-5"

    # Word pictures. "auto" uses Cloudflare R2 when all four R2 values below are set and has no pictures otherwise;
    # "memory" keeps them in the API process (for trying it locally, lost on restart); "off" turns them off.
    image_storage: str = "auto"
    r2_account_id: str | None = None
    r2_access_key_id: str | None = None
    r2_secret_access_key: str | None = None
    r2_bucket: str | None = None
    # Optional: the public address of the bucket (an r2.dev or custom domain). Pictures are then plain cacheable links;
    # without it each picture gets a signed link that expires after a few hours.
    r2_public_url: str | None = None
    # Which open picture sets give the shared words a picture (see scripts/import_images.py for the licences). Empty = none.
    word_image_sets: str = ""

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        # Neon hands out postgres:// or postgresql://; SQLAlchemy needs the psycopg3 driver name.
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
