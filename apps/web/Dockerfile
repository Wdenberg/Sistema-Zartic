# syntax=docker/dockerfile:1.7
# Build do front do Zartic 360° (ADR-013 §2.2). Contexto = RAIZ do repositório (monorepo pnpm), como na imagem da API.
# Não gera imagem para rodar: o deploy/deploy.sh exporta só os arquivos estáticos, que o Caddy serve. Assim o servidor
# não precisa de Node:
#   docker build -f apps/web/Dockerfile --target dist --output type=local,dest=apps/web/dist.new .

ARG NODE_IMAGE=node:22-slim
ARG PNPM_VERSION=12.25.1

FROM ${NODE_IMAGE} AS build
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
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "web..."
# Só o que o build usa: os testes e restos locais (node_modules, dist) ficam de fora.
COPY apps/web/index.html apps/web/vite.config.ts apps/web/csp.ts apps/web/tsconfig.json apps/web/tsconfig.app.json apps/web/tsconfig.node.json apps/web/
COPY apps/web/src apps/web/src
COPY apps/web/public apps/web/public
COPY apps/web/scripts apps/web/scripts
# O orçamento de bundle também barra a implantação. O manifesto do build (dist/.vite) não vai para o servidor.
RUN pnpm --filter web build \
 && pnpm --filter web bundle:check \
 && rm -rf apps/web/dist/.vite

# Só os arquivos estáticos, exportados com --output type=local.
FROM scratch AS dist
COPY --from=build /repo/apps/web/dist /
