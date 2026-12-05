# ─── Stage 1: Builder ────────────────────────────────────────────────────────
FROM node:20-slim AS builder

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

RUN apt-get update -y \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/api/prisma ./apps/api/prisma/

RUN pnpm install --frozen-lockfile --filter api...

COPY apps/api ./apps/api

RUN pnpm --filter api exec prisma generate
RUN pnpm --filter api run build
RUN pnpm --filter api --prod deploy --legacy /prod/api

# Generate Prisma Client ngay trong bundle /prod/api để Stage 2 luôn có sẵn .prisma/client
RUN mkdir -p /prod/api/prisma && cp -r /app/apps/api/prisma/* /prod/api/prisma/
RUN /prod/api/node_modules/.bin/prisma generate --schema=/prod/api/prisma/schema.prisma

# ─── Stage 2: Runner ─────────────────────────────────────────────────────────
FROM node:20-slim AS runner

RUN apt-get update -y \
    && apt-get install -y --no-install-recommends openssl wget \
    && rm -rf /var/lib/apt/lists/*

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 --ingroup nodejs nestjs

WORKDIR /app

COPY --from=builder --chown=nestjs:nodejs /prod/api/node_modules ./node_modules
COPY --from=builder --chown=nestjs:nodejs /prod/api/package.json ./package.json
COPY --from=builder --chown=nestjs:nodejs /app/apps/api/dist ./dist
COPY --from=builder --chown=nestjs:nodejs /app/apps/api/prisma ./prisma
COPY --from=builder --chown=nestjs:nodejs --chmod=755 /app/apps/api/scripts/start.sh ./scripts/start.sh

USER nestjs

EXPOSE 5000

CMD ["./scripts/start.sh"]