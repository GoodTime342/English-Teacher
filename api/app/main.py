from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from .config import get_settings
from .db import engine
from .routers import achievements, dashboard, dev_uploads, pictures, placement, progress, scenarios, sessions, users, vocab

app = FastAPI(title="Talkwise API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (users.router, placement.router, scenarios.router, dashboard.router, sessions.router, vocab.router, pictures.router, progress.router, achievements.router, dev_uploads.router):
    app.include_router(r, prefix="/api")


@app.get("/health")
def health():
    with engine.connect() as conn:
        conn.execute(text("select 1"))
    return {"ok": True}


# In the Docker image the built frontend sits in ./static; serve it last so it never shadows the API.
STATIC = Path(__file__).resolve().parent.parent / "static"
if STATIC.is_dir():
    app.mount("/", StaticFiles(directory=STATIC, html=True), name="web")
