# One image serves the API and the built frontend (same origin, no CORS, no second service).
FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# Vite bakes this in at build time. Render and Railway pass a service's variables as build args, so set it in the dashboard before the first build.
ARG VITE_BOT_URL
RUN npm run build

FROM python:3.13-slim
# A fixed uv, so two builds of the same commit install the same way (raise it on purpose, together with uv.lock if needed)
COPY --from=ghcr.io/astral-sh/uv:0.12.1 /uv /usr/local/bin/uv
WORKDIR /app
COPY api/pyproject.toml api/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY api/ ./
COPY --from=web /web/dist ./static
ENV PATH="/app/.venv/bin:$PATH" PORT=8010
# Migrate, seed and apply the picture sets named in WORD_IMAGE_SETS on every start (all idempotent), then serve. A failed
# picture import only prints a note: the app must still come up.
CMD ["sh", "-c", "alembic upgrade head && python -m scripts.seed && (python -m scripts.import_images || echo 'picture import skipped') && uvicorn app.main:app --host 0.0.0.0 --port $PORT"]
