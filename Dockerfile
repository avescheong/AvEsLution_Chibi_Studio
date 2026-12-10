# AvEsLuTion Chibi Studio v4.3.5 — Self-Hosted Production Container (Canonical: Dockerfile.studio)
# Bundles Node 20 + Python 3 + FFmpeg + libcairo2 + CJK/Studio fonts + sealed engine_v43

FROM node:20-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* bun.lock* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY . .
RUN npm run build

FROM node:20-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENGINE_MAX_WORKERS=2 \
    STUDIO_WORK_DIR=/data/studio_work

# Install Python 3, FFmpeg, Cairo, and offline Latin + CJK fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    ffmpeg \
    libcairo2 \
    libcairo2-dev \
    pkg-config \
    libglib2.0-0 \
    libgl1 \
    fontconfig \
    fonts-liberation \
    fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*

# Install pinned engine_v43 Python dependencies into a clean virtualenv
COPY engine_v43/requirements.txt ./engine_v43/requirements.txt
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/venv/bin/pip install --no-cache-dir -r engine_v43/requirements.txt
ENV PATH="/opt/venv/bin:$PATH"

# Copy runtime Node dependencies, compiled frontend + server bundle, engine, and shared assets
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/engine_v43 ./engine_v43
COPY --from=builder /app/shared_assets ./shared_assets
COPY --from=builder /app/agent.md ./agent.md
COPY --from=builder /app/STUDIO_MANIFEST.json ./STUDIO_MANIFEST.json
COPY --from=builder /app/HANDOVER_CURRENT.md ./HANDOVER_CURRENT.md
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json

# Register bundled studio fonts in /usr/local/share/fonts/studio/ and refresh font cache
RUN mkdir -p /data/studio_work /app/episodes /app/99_Archive /usr/local/share/fonts/studio \
    && cp -r /app/shared_assets/fonts/. /usr/local/share/fonts/studio/ 2>/dev/null || true \
    && fc-cache -f

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "run", "start:prod"]
