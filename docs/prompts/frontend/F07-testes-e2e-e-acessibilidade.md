# F07 — Suíte E2E e acessibilidade

**Pré-requisitos:** F03 e ao menos dois módulos em F04
**Leitura obrigatória do agente:** requisitos de cada módulo em `docs/spec/` e `SPEC.md` §3.7 e §8.2 (fluxo do front); ADR-013

---

## Prompt

1. Playwright com projeto que sobe `docker compose` (postgres e redis; os arquivos ficam no disco local, ADR-015), a API com seed determinístico (organização, proprietário e 3 usuários com perfis diferentes, dados fictícios) e o front.
2. Cenários mínimos:
   - login/logout/convite;
   - renovação transparente da sessão;
   - **logout com duas abas:** duas páginas no mesmo contexto do Playwright, que compartilham os cookies. Logout na aba A. Na aba B, a próxima chamada à API leva a `/login?next=<tela atual>` numa única navegação: sem laço em `/login`, sem mensagem de erro presa na tela e sem chamar o refresh (`SPEC.md` §8.2, "sem cookie CSRF"). Rode duas vezes: com a aba B que ainda não renovou a sessão e com a aba B que já renovou ao menos uma vez (o caso do achado 1 da [revisão independente do PR #14](../../reviews/2026-12-13-pr14-f02.md)). Na mesma situação, "Sair" na aba B também termina em `/login`, qualquer que seja a resposta do `POST /api/auth/logout`;
   - **corrida de renovação entre abas (`409 refresh_race`, nota 10 da mesma revisão):**
     - duas páginas no mesmo contexto, com o access vencido. Para simular o vencimento sem esperar o TTL, apague só o cookie do access no contexto;
     - as duas fazem uma chamada ao mesmo tempo. Uma renova; a outra recebe `409` com `details.reason = "refresh_race"` e repete a chamada original uma vez (`SPEC.md` §8.2, passo 4);
     - as duas chamadas terminam com sucesso, e nenhuma aba vai ao login;
     - repita o cenário muitas vezes (ao menos 20 por navegador). Assim ele pega a janela em que os cookies novos ainda não chegaram ao navegador quando a repetição sai;
     - se a repetição receber `401`, é defeito do cliente, e a correção entra na própria F07. Por exemplo: depois do `409`, repetir só quando o cookie CSRF mudar, com um limite curto de espera;
   - suspensão de usuário derrubando a sessão aberta noutro contexto;
   - importação de clientes CSV;
   - sincronização com Auvo **simulado** (servidor fake no Compose de teste);
   - revisão de relatório com conflito de revisão;
   - processo com upload e conclusão de etapa;
   - usuário sem escopo não vê nem consegue executar ações.
   - **Navegadores:** os cenários de sessão (renovação, logout com duas abas, corrida de renovação, suspensão) rodam em Chromium, Firefox e WebKit. Neles, confira também o que a nota 7 da mesma revisão deixou a confirmar fora do Chrome: a ponte `window.ZarticApi` existe antes de o legado rodar (ordem entre os scripts `defer` e o módulo do app), e um POST com corpo JSON e um upload `FormData` são repetidos com o mesmo corpo depois do refresh. Os demais cenários podem rodar só no Chromium.
3. `@axe-core/playwright` nas telas principais, sem violações "serious/critical".
4. Job de CI separado (`e2e`), obrigatório para merge em `main` quando o PR tocar `apps/web` ou contratos da API.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
