# F00 — Definir a estratégia de refatoração do front (ADR-013)

**Pré-requisitos:** B00 concluído
**Leitura obrigatória do agente:** `AGENTS.md`, `SPEC.md` §8.2, ADR-001, 004, 005, 011; código em `app/`, `public/`, `components/`

---

## Prompt

Você é um arquiteto front-end sênior. Analise o front atual e **escreva o ADR-013 (status Proposto)** com a estratégia de refatoração. **Não altere código nesta tarefa.**

Fatos do front atual, para confirmar e detalhar:
- Next 16 via vinext em Cloudflare Workers. `app/page.tsx` só carrega 11 scripts de `public/` (`core.js`, `icons.js`, `reporting.js`, `report360*.js`, `admin.js`, `processes.js`, `recruitment*.js`, `internal.js`).
- Cerca de 200 KB de JavaScript puro minificado, com roteamento por `location.hash`, renderização por `innerHTML` com o helper `esc()` e estado global (`window.ZarticCore`).
- Três clientes HTTP duplicados (`api()` em `internal.js`, `processes.js` e `recruitment.js`) apontando para `/api/internal/*`, `/api/processes/*` e `/api/recruitment/*`.
- Autenticação pela hospedagem (`app/chatgpt-auth.ts`), sem tela de login.
- `localStorage` para modo demo/real. `public/demo/` e `public/questionarios/` são subaplicações.
- Componentes shadcn em `components/ui` não usados.

O ADR deve comparar pelo menos:
- **(A)** manter JS puro, mas modularizado com Vite + TypeScript gradual;
- **(B)** migração incremental para Vite + React + TypeScript (SPA estática servida pelo proxy, mesma origem), módulo a módulo, convivendo com as telas legadas;
- **(C)** reescrita completa.

Recomende uma opção, com justificativa. Defina:
- build e servidor (SPA estática no Caddy; dev com proxy `/api` → `:3333`);
- tipos gerados do OpenAPI (`openapi-typescript`);
- camada única de cliente HTTP;
- gestão de estado de servidor (ex.: TanStack Query, se a opção B);
- roteamento;
- política de XSS (proibir `innerHTML` com dados sem escape, CSP sem `unsafe-inline`);
- testes (Vitest + Playwright);
- ordem de migração dos módulos;
- critério de "pronto" de cada etapa.

Salve em `docs/ADR/013-estrategia-frontend.md` seguindo o template e atualize `docs/ADR/README.md`.
**Pare após escrever o ADR e peça a aprovação do mantenedor.** As tarefas F01+ dependem dessa decisão; ajuste-as se a opção aprovada for diferente da B.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
