from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from .config import get_settings
from .db import engine
from .routers import dashboard, placement, progress, scenarios, sessions, users, vocab

app = FastAPI(title="Talkwise API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (users.router, placement.router, scenarios.router, dashboard.router, sessions.router, vocab.router, progress.router):
    app.include_router(r, prefix="/api")


@app.get("/health")
def health():
    with engine.connect() as conn:
        conn.execute(text("select 1"))
    return {"ok": True}
