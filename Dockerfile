FROM python:3.12-slim AS builder

WORKDIR /build
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir -r requirements.txt

FROM python:3.12-slim AS runtime

RUN groupadd --system aegismesh && useradd --system --gid aegismesh --create-home aegismesh
WORKDIR /app

COPY --from=builder /opt/venv /opt/venv
COPY alembic.ini ./
COPY backend ./backend
COPY migrations ./migrations
COPY scripts ./scripts

RUN mkdir -p /app/data && chown -R aegismesh:aegismesh /app
USER aegismesh

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    AEGIS_DB_PATH=/app/data/aegismesh.sqlite3 \
    AEGIS_CORS_ORIGINS=["http://127.0.0.1:3000","http://localhost:3000"]

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"]

CMD ["sh", "-c", "alembic upgrade head && exec uvicorn backend.app:create_app --factory --host 0.0.0.0 --port 8000 --no-access-log"]

