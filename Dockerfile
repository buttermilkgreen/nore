# syntax=docker/dockerfile:1

# Stage 1: Build React + TypeScript + Tailwind + shadcn/ui SPA
FROM node:26-alpine AS frontend-builder
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Final Lightweight Python Runtime
FROM python:3.12-slim

ARG SHIPSY_COMMIT_SHA=""
ARG SHIPSY_BUILD_CHANNEL=""

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    SHIPSY_COMMIT_SHA=${SHIPSY_COMMIT_SHA} \
    SHIPSY_BUILD_CHANNEL=${SHIPSY_BUILD_CHANNEL} \
    DB_PATH=/data/ais_records.db \
    HOST=0.0.0.0 \
    PORT=8000 \
    STREAM_PORT=5001

WORKDIR /app

# Create non-root user and persistent data volume directory
RUN groupadd --gid 1000 shipsy \
    && useradd --uid 1000 --gid shipsy --shell /bin/sh --create-home shipsy \
    && mkdir -p /data \
    && chown -R shipsy:shipsy /data /app \
    && chmod 750 /data

COPY requirements.txt .
RUN pip install --upgrade pip \
    && pip install -r requirements.txt

COPY --chown=shipsy:shipsy app ./app
COPY --chown=shipsy:shipsy CHANGELOG.md ./CHANGELOG.md
COPY --from=frontend-builder --chown=shipsy:shipsy /build/dist ./frontend/dist

USER shipsy

EXPOSE 8000
EXPOSE 5001/udp
EXPOSE 5001/tcp

VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
