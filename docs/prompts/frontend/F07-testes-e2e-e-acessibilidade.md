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

---

## Relatório de entrega (2026-12-23, `feat/web-f07-e2e-acessibilidade`)

### 1. Resumo
- `pnpm --filter web e2e` sobe PostgreSQL, Redis e um Auvo simulado (`e2e/compose.yml`), roda o Playwright e derruba tudo. São 76 testes: módulos, sessão em Chromium, Firefox e WebKit, Auvo e acessibilidade.
- **Defeito corrigido no cliente:** depois do `409 refresh_race`, a chamada era repetida na hora e levava `401` quando os cookies novos ainda não tinham chegado. Reproduzido nos três motores com os cookies atrasados. Agora o cliente espera o cookie CSRF mudar, até 2 s.
- **Contraste:** o axe reprovou textos em todas as telas. As cores passaram para os tons do `design.md`.
- **CI:** job `e2e`, que sempre reporta e só roda os cenários quando o PR toca o front, a API, as dependências ou a própria CI.

### 2. Arquivos
- E2E: `apps/web/e2e/` (`compose.yml`, `auvo/`, `slot.mjs`, `session.ts`, `session.spec.ts`, `auvo.spec.ts`, `a11y.spec.ts`; `env.ts`, `auth.spec.ts` e `seed.setup.ts` alterados), `scripts/e2e.mjs`, `playwright.config.ts`, `vite.config.ts`, `package.json`, `pnpm-lock.yaml`, `eslint.config.js`, `tsconfig.node.json`, `.gitignore`.
- App: `src/api/session-fetch.ts` e o teste, `src/app/UserMenu.tsx`, `src/app/Shell.test.tsx`, `src/styles/*.css`.
- CI e documentação: `.github/workflows/ci.yml`, `SPEC.md` §8.2, `DEVELOPER.md` §6.3 e §7.3, `apps/web/README.md`, fragmento do changelog.

### 3. Decisões fora da documentação
- **Do mantenedor (2026-12-23):** Compose só de teste, também na CI, e a dependência de desenvolvimento `@axe-core/playwright` (MPL-2.0, da Deque; o Playwright não tem verificação de acessibilidade própria).
- **Auvo simulado sem variável na API:** o desvio é um módulo carregado só no E2E. Uma variável permitiria mandar as credenciais do Auvo a outro endereço.
- **`E2E_DATABASE_URL` saiu:** o banco é sempre o do Compose, o que resolve o risco de rodar as migrations no banco errado.
- **Vagas (`E2E_SLOT`):** permitem rodar partes do E2E ao mesmo tempo.
- **Ponte `window.ZarticApi`:** não se aplica. Ela saiu com o legado na F04, e `tests/no-legacy-globals.test.ts` confere que não voltou.
- **Cenários que já existiam** e ficaram como estavam: convite, CSV, relatório com `409`, processo com upload, usuário sem escopo.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- ✅ API (sem mudança): `typecheck` e `lint` limpos; 954 testes passaram e 8 foram pulados.
- ✅ Front: `typecheck` e `lint` limpos; 472 testes; `build` e `bundle:check` ok.
- ✅ E2E: 76 de 76 numa execução única, com o comando da CI.
- ✅ Sem `console.log`, `any` ou `TODO`.

**Segurança**
- N/A `config.access`, `organization_id` e Zod: nenhuma rota, consulta ou entrada nova.
- ✅ Nenhum segredo: credenciais e dados do E2E são fictícios.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A schemas e `/docs`: a API não mudou.
- ✅ `SPEC.md` §8.2 e fragmento do changelog.
- N/A ADR: nenhuma decisão arquitetural mudou.
- N/A `.env.example`: as variáveis novas são só do E2E.

**Operação**
- N/A auditoria, métricas e cache: nada de backend.

### 5. Pendências e riscos
- **Revisão independente:** a mudança em `session-fetch.ts` é área sensível (`DEVELOPER.md` §7.3, item 4) e ainda não foi revisada.
- **Job `e2e`:** ainda não rodou no GitHub. Depois do primeiro verde, marque-o como obrigatório na `main` e na `Developer`.
- **`403 CSRF_INVALID` no refresh com o cookie presente:** quando a outra aba troca o cookie entre a leitura e o envio, a chamada ainda termina em erro, como o `SPEC.md` §8.2 descreve. Não apareceu nas rodadas; tratar como a corrida do `409` seria uma mudança pequena, numa tarefa própria.
- **axe:** cobre as telas principais e seis janelas. Não cobre os questionários estáticos nem as violações *moderate* e *minor*.
- **WebKit em Ubuntu novo:** pode faltar biblioteca do sistema; `playwright install --with-deps` resolve (pede sudo).
