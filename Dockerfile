# ZIGUI — um único serviço: o FastAPI entrega a API (/api) e as telas do PWA no mesmo domínio
# (necessário para o cookie de login funcionar).

# ---------- 1) Telas (React + Vite) ----------
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# O ID do cliente Google entra nas telas no momento do build (não é secreto).
ARG VITE_GOOGLE_CLIENT_ID
ENV VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}
RUN test -n "$VITE_GOOGLE_CLIENT_ID" || (echo "Defina VITE_GOOGLE_CLIENT_ID nas variáveis do Render" && exit 1)
RUN npm run build

# ---------- 2) Servidor (FastAPI) ----------
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    ENVIRONMENT=production STATIC_DIR=/app/static
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install -r requirements.txt
COPY backend/ ./
COPY --from=web /web/dist ./static
RUN useradd --create-home zigui && chown -R zigui /app
USER zigui
EXPOSE 10000
# Aplica as migrations (idempotentes, com trava) e sobe a API. O Render define $PORT.
CMD ["sh", "-c", "python -m migrations up && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-10000} --proxy-headers --forwarded-allow-ips='*'"]
