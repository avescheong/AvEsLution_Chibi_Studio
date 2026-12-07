# AvEsLuTion Chibi Studio v4.3.1 — Self-Hosted Production Container
# Bundles Node 20 + Python 3.11 + FFmpeg + libcairo2 + sealed engine_v43

FROM node:20-bookworm-slim AS builder
WORKDIR /app

COPY package.json bun.lock* ./
RUN npm install

COPY . .
RUN npm run build

FROM node:20-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENGINE_MAX_WORKERS=2 \
    STUDIO_WORK_DIR=/data/studio_work

# Install Python 3, FFmpeg, Cairo, and baseline offline fonts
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
    fonts-noto-core \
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

# Register any bundled offline studio fonts in shared_assets/fonts/
RUN mkdir -p /data/studio_work /app/episodes /app/99_Archive /usr/local/share/fonts/aveslution \
    && cp /app/shared_assets/fonts/*.ttf /app/shared_assets/fonts/*.otf /usr/local/share/fonts/aveslution/ 2>/dev/null || true \
    && fc-cache -f

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.mjs"]
