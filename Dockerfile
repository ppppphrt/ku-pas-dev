FROM node:24-bookworm-slim AS web
WORKDIR /build
COPY frontend/package.json frontend/pnpm-lock.yaml ./
RUN npx --yes pnpm@11.0.0 install --frozen-lockfile
COPY frontend/ ./
RUN VITE_API_URL=/api VITE_DEMO_MODE=true npx --yes pnpm@11.0.0 build

FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt ./
COPY backend/requirements-semantic.txt backend/
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py ./
COPY backend/ backend/
COPY database/db_main/sql/004_kupas_snapshot.sql database/db_main/sql/
COPY database/db_main/ops/grant_catalog_reader.sql database/db_main/ops/
COPY --from=web /build/dist/ frontend/dist/
USER 10001
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
