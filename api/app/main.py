import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from .config import get_settings
from .db import engine
from .spa import SPAStaticFiles
from .routers import achievements, admin, arena, assistant, feedback, auth, dashboard, dev_uploads, llm, news, packs, path, pictures, placement, progress, pronunciation, scenarios, sessions, users, vocab, vocab_test

app = FastAPI(title="Talkwise API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

def refuse_fake_tokens_on_render(fake_tokens: bool, environ) -> None:
    """GOOGLE_FAKE_TOKENS lets anybody sign in as anybody: it is for tests only, so the app will not start with it on Render."""
    if fake_tokens and environ.get("RENDER"):
        raise RuntimeError("GOOGLE_FAKE_TOKENS is for testing and must not be set on Render")


refuse_fake_tokens_on_render(get_settings().google_fake_tokens, os.environ)

for r in (vocab_test.router, path.router, news.router, pronunciation.router, llm.router, assistant.router, auth.router, users.router, placement.router, scenarios.router, dashboard.router, sessions.router, vocab.router, packs.router, pictures.router, progress.router, achievements.router, dev_uploads.router, feedback.router, admin.router, arena.router):
    app.include_router(r, prefix="/api")


@app.get("/health")
def health():
    with engine.connect() as conn:
        conn.execute(text("select 1"))
    return {"ok": True}


# In the Docker image the built frontend sits in ./static; serve it last so it never shadows the API.
STATIC = Path(__file__).resolve().parent.parent / "static"
if STATIC.is_dir():
    app.mount("/", SPAStaticFiles(directory=STATIC, html=True), name="web")
