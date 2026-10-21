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
