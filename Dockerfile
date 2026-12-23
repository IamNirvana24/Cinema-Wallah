FROM node:22-alpine AS frontend-build

WORKDIR /app/framefind

COPY framefind/package.json framefind/package-lock.json ./
RUN npm ci

COPY framefind/ ./
RUN npm run build

FROM python:3.12-slim AS backend-runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

COPY framefind/backend/requirements.txt /tmp/framefind-requirements.txt
RUN pip install --no-cache-dir -r /tmp/framefind-requirements.txt gunicorn

COPY artifacts/ ./artifacts/
COPY tmdb_5000_movies.csv ./tmdb_5000_movies.csv
COPY framefind/backend/ ./framefind/backend/
COPY framefind/public/ ./framefind/public/
COPY --from=frontend-build /app/framefind/dist/ ./framefind/dist/

EXPOSE 10000

CMD ["sh", "-c", "exec gunicorn --chdir framefind/backend app:app --bind 0.0.0.0:${PORT:-10000} --workers 1 --threads 4 --timeout 120"]
