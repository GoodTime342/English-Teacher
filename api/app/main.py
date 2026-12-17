import asyncio
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from .config import get_settings, on_host
from .db import SessionLocal, engine
from .services import news as news_service
from .services import secret_store
from .spa import SPAStaticFiles
from .routers import achievements, admin, admin_news, admin_personas, admin_questions, admin_scenarios, admin_words, arena, assistant, billing, feedback, auth, dashboard, dev_uploads, llm, news, packs, path, pictures, placement, progress, pronunciation, scenarios, sessions, teacher_voices, teachers, users, vocab, vocab_test, word_speech

@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Keys set from the admin keys page replace the environment's, from the first request on."""
    with SessionLocal() as db:
        secret_store.apply_overrides(db)
    news_task = asyncio.create_task(news_service.scheduler_loop())
    try:
        yield
    finally:
        news_task.cancel()
        await asyncio.gather(news_task, return_exceptions=True)


app = FastAPI(title="Parlavo API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def refuse_fake_tokens_on_render(fake_tokens: bool, environ) -> None:
    """GOOGLE_FAKE_TOKENS lets anybody sign in as anybody: it is for tests only, so the app will not start with it on Render or Railway."""
    if fake_tokens and on_host(environ):
        raise RuntimeError("GOOGLE_FAKE_TOKENS is for testing and must not be set on Render or Railway")


refuse_fake_tokens_on_render(get_settings().google_fake_tokens, os.environ)

for r in (vocab_test.router, path.router, news.router, pronunciation.router, llm.router, assistant.router, auth.router, users.router, placement.router, scenarios.router, dashboard.router, sessions.router, teachers.router, teacher_voices.router, vocab.router, packs.router, pictures.router, progress.router, achievements.router, dev_uploads.router, feedback.router, admin.router, admin_scenarios.router, admin_questions.router, admin_words.router, admin_personas.router, admin_news.router, arena.router, word_speech.router, billing.router):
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
