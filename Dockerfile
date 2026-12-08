# syntax=docker/dockerfile:1

FROM node:22-alpine AS base

# Stage 1: Dependências
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml* ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

# Stage 2: Desenvolvimento (perfil dev do compose)
FROM deps AS dev
WORKDIR /app
COPY . .
ENV HOSTNAME="0.0.0.0"

# Stage 3: Build
FROM base AS builder
WORKDIR /app

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

COPY --from=deps /app/node_modules ./node_modules
# Reaproveita o pnpm baixado pelo corepack no estágio deps (build de prévia sem rede para o registry).
COPY --from=deps /root/.cache/node/corepack /root/.cache/node/corepack
COPY . .

# Variáveis públicas entram no bundle do cliente durante o next build.
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_BASE_PATH
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH

# Placeholders de build: evitam exigir segredos reais na imagem.
ENV MONGODB_URI="mongodb://localhost:27017/dummy"
ENV NEXT_TELEMETRY_DISABLED=1
# Host/runner com pouca memória: heap maior evita OOM no next build.
ENV NODE_OPTIONS=--max-old-space-size=4096

RUN pnpm run build

# Stage 4: Runner
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
RUN mkdir .next && chown nextjs:nodejs .next
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

CMD ["node", "server.js"]
