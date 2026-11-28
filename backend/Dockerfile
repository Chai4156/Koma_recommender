FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DB_PATH=/app/catalog_v1.sqlite \
    CACHE_DB_PATH=/tmp/state_v1.sqlite \
    TAXONOMY_PATH=/app/taxonomy_v1.json \
    CORS_ORIGINS="https://komarec.netlify.app" \
    GEMINI_DAILY_CAP=500 \
    RATE_LIMIT_PER_MIN=20 \
    TRUST_PROXY=true

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 8080

CMD ["sh", "-c", "exec uvicorn api:app --host 0.0.0.0 --port ${PORT:-8080}"]