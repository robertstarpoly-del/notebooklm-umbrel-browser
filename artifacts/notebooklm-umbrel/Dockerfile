FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS build

WORKDIR /workspace
RUN corepack enable && corepack prepare pnpm@10.26.1 --activate
COPY . .
RUN pnpm install --frozen-lockfile --filter @workspace/notebooklm-umbrel...
ENV PORT=3000
ENV BASE_PATH=/
RUN pnpm --filter @workspace/notebooklm-umbrel run build

FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    chromium \
    chromium-sandbox \
    fonts-liberation \
    fonts-noto-color-emoji \
    fonts-noto-core \
    gosu \
    python3-websockify \
    tini \
    xdotool \
    x11vnc \
    xvfb \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY artifacts/notebooklm-umbrel/runtime/package.json ./package.json
RUN npm install --omit=dev --ignore-scripts
COPY --from=build /workspace/artifacts/notebooklm-umbrel/dist ./dist
COPY artifacts/notebooklm-umbrel/runtime/server.mjs ./runtime/server.mjs
COPY artifacts/notebooklm-umbrel/entrypoint.sh ./entrypoint.sh

RUN groupadd --system app \
  && useradd --system --gid app --home-dir /data --shell /usr/sbin/nologin app \
  && mkdir -p /data/chromium \
  && chown -R app:app /data \
  && chmod 0755 /app/entrypoint.sh

ENV PORT=3000
ENV BROWSER_DATA_DIR=/data
ENV BROWSER_RESOLUTION=1440x900
ENV NOTEBOOKLM_URL=https://notebooklm.google.com/

EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--", "/app/entrypoint.sh"]
