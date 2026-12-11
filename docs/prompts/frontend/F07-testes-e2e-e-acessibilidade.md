# F07 — Suíte E2E e acessibilidade

**Pré-requisitos:** F03 e ao menos dois módulos em F04
**Leitura obrigatória do agente:** requisitos de cada módulo em `docs/spec/` e `SPEC.md` §3.7; ADR-013

---

## Prompt

1. Playwright com projeto que sobe `docker compose` (postgres e redis; os arquivos ficam no disco local, ADR-015), a API com seed determinístico (organização, proprietário e 3 usuários com perfis diferentes, dados fictícios) e o front.
2. Cenários mínimos:
   - login/logout/convite;
   - renovação transparente da sessão;
   - suspensão de usuário derrubando a sessão aberta noutro contexto;
   - importação de clientes CSV;
   - sincronização com Auvo **simulado** (servidor fake no Compose de teste);
   - revisão de relatório com conflito de revisão;
   - processo com upload e conclusão de etapa;
   - usuário sem escopo não vê nem consegue executar ações.
3. `@axe-core/playwright` nas telas principais, sem violações "serious/critical".
4. Job de CI separado (`e2e`), obrigatório para merge em `main` quando o PR tocar `apps/web` ou contratos da API.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
