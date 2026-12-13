# F01 — Desacoplar o front da hospedagem Sites e criar o build próprio

**Pré-requisitos:** F00 aprovado
**Leitura obrigatória do agente:** ADR-011, ADR-013

---

## Prompt

Transforme o front em `apps/web` com build próprio, conforme o ADR-013:
1. Mova o front para `apps/web` (o histórico do git deve ser preservado com `git mv`).
2. Remova a dependência da hospedagem:
   - `vinext`, `wrangler`, `@cloudflare/*`;
   - `worker/`, `.openai/hosting.json`, `cloudflare-env.d.ts`;
   - `app/chatgpt-auth.ts`;
   - **todas** as rotas `app/api/*` (o backend agora é `apps/api`);
   - `db/`, `drizzle/`, `drizzle.config.ts` do front;
   - componentes `components/ui` e dependências não utilizadas.
   Antes de remover qualquer `lib/*.ts` que o backend porta, confirme que ele já foi portado (B03–B08) ou registre a pendência.
3. Configure Vite + React + TypeScript (ADR-013 §2.1 e §2.2):
   - `index.html` com `#root` (React) e os contêineres do legado (`#app`, `#modal`, `#toast`). Os scripts legados vão para `public/legacy/` e são carregados como scripts clássicos, na mesma ordem de `app/page.tsx`, sem passar pelo bundler (eles compartilham declarações de topo);
   - dev server em `:3000` com proxy `/api` e `/health` → `http://localhost:3333` (mesma origem, sem CORS);
   - build estático em `apps/web/dist`, com hash no nome dos arquivos de `dist/assets/`;
   - TypeScript com as flags da API e ESLint *flat* com `typescript-eslint`, como em `apps/api`; scripts `typecheck`, `lint`, `test` e `build` no pacote;
   - o CSS atual (`styles.css`, `internal.css`, `processes.css`, `recruitment.css`) importado pelo Vite.
4. Produção sem serviço `web` (ADR-011, nota do B11; ADR-013 §2.2): o Caddy monta `apps/web/dist` somente leitura (`WEB_ROOT`), e o `deploy/deploy.sh` gera o `dist` num container Node, sem Node no servidor. No `deploy/Caddyfile`:
   - *fallback* para `/index.html` **só** nas rotas do app (ADR-013 §2.6: `/`, `/login`, `/convite` e `/<módulo>` ou `/<módulo>/*`). Qualquer outro caminho continua arquivo ou `404`, e o `deploy/smoke-test.sh` segue valendo;
   - `/assets/*` com `public, max-age=31536000, immutable`; `index.html` e arquivos sem hash com `no-cache`;
   - `/questionarios/*` só com sessão: `forward_auth` contra `GET /api/auth/me` e, sem sessão, redirecionamento para `/login?next=<página>` (ADR-013 §2.13; a tela de login chega na F03).

   No smoke test, acrescente: rotas do app `200`, caminho desconhecido `404` e questionário sem sessão redirecionado ao login. Atualize o `DEVELOPER.md` §3 e §7.4. A mudança toca o proxy e o acesso: precisa da revisão independente (`DEVELOPER.md` §7.3).
5. Subaplicações (ADR-013 §2.13): `public/questionarios` continua nas mesmas URLs, que são contrato da API; `public/demo` sai do build.
6. CI: job `web` (ADR-013 §2.8) com install de lockfile congelado, `typecheck`, `lint`, `test`, `build`, `pnpm audit --prod` do front, orçamento de bundle (ADR-013 §2.12) e a conferência de que a lista de rotas do Caddyfile bate com a do router. Tire do `DEVELOPER.md` §7.3 a exceção do front legado na varredura.

### Critério de aceite
`pnpm --filter web dev` abre a aplicação legada consumindo a API nova por proxy (as telas que dependem de endpoints ainda não migrados podem falhar, mas devem mostrar uma mensagem, sem quebrar o carregamento); `pnpm --filter web build` gera artefatos estáticos.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
