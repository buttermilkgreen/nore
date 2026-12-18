# syntax=docker/dockerfile:1

# Stage 1: Build React + TypeScript + Tailwind + shadcn/ui SPA
FROM node:20-alpine AS frontend-builder
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Final Lightweight Python Runtime
FROM python:3.15-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DB_PATH=/data/ais_records.db \
    HOST=0.0.0.0 \
    PORT=8000 \
    STREAM_PORT=5001

WORKDIR /app

# Create non-root user and persistent data volume directory
RUN groupadd --gid 1000 nore \
    && useradd --uid 1000 --gid nore --shell /bin/sh --create-home nore \
    && mkdir -p /data \
    && chown -R nore:nore /data /app \
    && chmod 750 /data

COPY requirements.txt .
RUN pip install --upgrade pip \
    && pip install -r requirements.txt

COPY --chown=nore:nore app ./app
COPY --chown=nore:nore CHANGELOG.md ./CHANGELOG.md
COPY --from=frontend-builder --chown=nore:nore /build/dist ./frontend/dist

# Bake build metadata into a file (not ENV) so container managers like Portainer
# cannot pin stale commit SHAs or build channels across container updates.
ARG NORE_COMMIT_SHA=""
ARG NORE_BUILD_CHANNEL=""
RUN python -c 'import json, sys; open("/app/build_info.json", "w", encoding="utf-8").write(json.dumps({"commit_sha": sys.argv[1].strip()[:7], "build_channel": sys.argv[2].strip()}))' "${NORE_COMMIT_SHA}" "${NORE_BUILD_CHANNEL}" \
    && chown nore:nore /app/build_info.json

USER nore

EXPOSE 8000
EXPOSE 5001/udp
EXPOSE 5001/tcp

VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
