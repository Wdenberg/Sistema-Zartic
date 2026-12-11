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
3. Configure Vite (+ React/TS se opção B):
   - `index.html` carrega os scripts legados na mesma ordem de `app/page.tsx` como estratégia de transição;
   - dev server em `:3000` com proxy `/api` e `/health` → `http://localhost:3333` (mesma origem, sem CORS);
   - build estático em `apps/web/dist`.
4. Adicione o serviço `web` ao `docker-compose.yml` (imagem estática servida pelo Caddy, ou build montado no proxy) e atualize o `DEVELOPER.md` §3.
5. Mantenha `public/demo` e `public/questionarios` funcionando como estáticos, ou registre a decisão no ADR-013.

### Critério de aceite
`pnpm --filter web dev` abre a aplicação legada consumindo a API nova por proxy (as telas que dependem de endpoints ainda não migrados podem falhar, mas devem mostrar uma mensagem, sem quebrar o carregamento); `pnpm --filter web build` gera artefatos estáticos.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
