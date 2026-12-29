# syntax=docker/dockerfile:1.7
# Imagem da API Zartic 360°. Contexto de build = RAIZ do repositório (monorepo pnpm):
#   docker build -f apps/api/Dockerfile -t zartic360-api:<versão> .
# A mesma imagem roda no servidor da empresa e na nuvem; só o ambiente muda (RNF-13).

ARG NODE_IMAGE=node:22-slim
ARG PNPM_VERSION=12.25.1

# ── base: Node + pnpm ────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN npm install -g pnpm@${PNPM_VERSION} && npm cache clean --force
WORKDIR /repo
# Manifests do workspace: o lockfile é único e cobre todos os pacotes.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

# ── deps: todas as dependências da API (inclui dev, para compilar) ──────────
FROM base AS deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@zartic360/api..."

# ── build: TypeScript → dist ────────────────────────────────────────────────
FROM deps AS build
COPY apps/api/tsconfig.json apps/api/tsconfig.build.json apps/api/
COPY apps/api/src apps/api/src
RUN pnpm --filter @zartic360/api build

# ── prod-deps: só dependências de produção ──────────────────────────────────
FROM base AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@zartic360/api..."

# ── runtime: dist + migrations + node_modules de produção, sem root ──────────
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333 \
    MALLOC_ARENA_MAX=2
# MALLOC_ARENA_MAX: sem ele, o tratamento de fotos grandes (sharp) deixa memória presa na glibc: pico de 1,1 GB em vez de 0,75 GB.
WORKDIR /app
# Arquivos pertencem ao root e são só lidos pelo usuário `node` (sem escrita na própria imagem).
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY apps/api/migrations ./apps/api/migrations
COPY apps/api/package.json ./apps/api/package.json
# Raiz do armazenamento local (ADR-015): a única pasta gravável da API, só para o usuário `node`. O volume nomeado
# montado aqui herda esse dono e o modo 0700 no primeiro uso. Com STORAGE_DRIVER=s3 a pasta fica sem uso.
RUN install -d -o node -g node -m 0700 /data/uploads
ENV STORAGE_LOCAL_ROOT=/data/uploads
WORKDIR /app/apps/api
USER node
EXPOSE 3333
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3333)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# Migrations NÃO rodam aqui: `docker compose run --rm api node dist/cli/migrate.js` antes de subir (ADR-002).
CMD ["node", "dist/main.js"]
