# syntax=docker/dockerfile:1

FROM node:22-slim AS frontend-builder
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.ts tsconfig.json ./
COPY front ./front
RUN npm run build

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS python-builder
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim-bookworm AS runtime
WORKDIR /app

RUN groupadd --system app && useradd --system --gid app --home-dir /app app \
    && install -d -o app -g app /app/storage

ARG APP_VERSION=dev
ARG APP_COMMIT_SHA=""

ENV PATH="/app/.venv/bin:${PATH}" \
    PYTHONPATH="/app" \
    PYTHONUNBUFFERED=1 \
    PORT=8000 \
    DEBUG=0 \
    LOG_LEVEL=INFO \
    FORCE_HTTPS=0 \
    APP_VERSION=${APP_VERSION} \
    APP_COMMIT_SHA=${APP_COMMIT_SHA}

COPY --from=python-builder /app/.venv /app/.venv
COPY --chown=app:app amstramdam ./amstramdam
COPY --chown=app:app datasets.json ./datasets.json
COPY --chown=app:app data ./data
COPY --from=frontend-builder --chown=app:app /build/amstramdam/static/dist ./amstramdam/static/dist

USER app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/health', timeout=3)"

# Game rooms are held in memory; run a single gevent-websocket worker per container.
CMD ["sh", "-c", "exec gunicorn -k geventwebsocket.gunicorn.workers.GeventWebSocketWorker -w 1 --bind 0.0.0.0:${PORT:-8000} --access-logfile - --error-logfile - amstramdam.wsgi:app"]
