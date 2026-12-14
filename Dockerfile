# syntax=docker/dockerfile:1

FROM ubuntu:24.04 AS base

ENV DEBIAN_FRONTEND=noninteractive

# Install Node.js 24 and runtime libraries required by MapLibre GL Native + Xvfb
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    fonts-dejavu-core \
    gnupg \
    libcurl4 \
    libegl1 \
    libgl1 \
    libgl1-mesa-dri \
    libglx-mesa0 \
    libicu74 \
    libjpeg-turbo8 \
    libopengl0 \
    libpng16-16t64 \
    libuv1 \
    libwebp7 \
    libx11-6 \
    xauth \
    xvfb \
  && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
  && apt-get install -y --no-install-recommends nodejs \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# --- Build Stage ---
FROM base AS builder

RUN npm install -g pnpm@12.29.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/docs/package.json ./apps/docs/
COPY apps/server/package.json ./apps/server/
COPY packages/client/package.json ./packages/client/
RUN pnpm install --frozen-lockfile --filter @openmapshot/server...

COPY apps/server/nitro.config.ts apps/server/tsconfig.json ./apps/server/
COPY apps/server/server ./apps/server/server

RUN pnpm --filter @openmapshot/server build

# --- Production Runtime Stage ---
FROM base AS runner

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    LIBGL_ALWAYS_SOFTWARE=1

COPY --from=builder /app/apps/server/.output ./.output

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/health || exit 1

CMD ["xvfb-run", "--auto-servernum", "--server-args=-screen 0 2048x2048x24 -ac +extension GLX +render -noreset", "node", ".output/server/index.mjs"]
