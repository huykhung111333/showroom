FROM node:24-bookworm-slim AS build

ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY backend/package.json backend/package-lock.json ./
RUN npm ci

COPY backend/prisma ./prisma
COPY backend/prisma.config.ts ./
COPY backend/src ./src
COPY shared /shared
RUN DATABASE_URL=postgresql://prisma:prisma@127.0.0.1:5432/prisma_build npm run prisma:generate

FROM node:24-bookworm-slim AS api

ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system app && useradd --system --gid app --home-dir /app app
COPY backend/package.json backend/package-lock.json ./
COPY --from=build /app/node_modules ./node_modules
RUN npm prune --omit=dev && npm cache clean --force
COPY --chown=app:app backend/src ./src
COPY --chown=app:app backend/scripts ./scripts
COPY --chown=app:app shared /shared

USER app
EXPOSE 4000
CMD ["node", "src/server.js"]

FROM build AS migrate

ENV NODE_ENV=production
CMD ["npm", "run", "prisma:migrate:deploy"]
