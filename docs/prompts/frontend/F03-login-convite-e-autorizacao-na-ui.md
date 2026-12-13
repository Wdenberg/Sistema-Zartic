# F03 — Telas de login e convite, logout e autorização na interface

**Pré-requisitos:** F02 e B01
**Leitura obrigatória do agente:** `docs/spec/identidade.md` (RF-01–06, RN-09 e endpoints de autenticação), `SPEC.md` §8.2; ADR-003, ADR-013 (§2.3, §2.5 e §2.6)

---

## Prompt

1. **`/login`:**
   - e-mail e senha, com rótulos e mensagens acessíveis;
   - botão desabilitado durante o envio;
   - mensagem genérica de erro vinda da API e mensagem própria para 429;
   - sem "lembrar senha" via JS (deixe o gerenciador do navegador agir, com `autocomplete="username"`/`"current-password"`).
2. **`/convite`:**
   - lê o token do **fragmento** (`#token=...`) e o remove da barra com `history.replaceState` logo ao carregar;
   - campo de nova senha + confirmação, com a política do `SPEC.md` RNF-02 exibida antes do envio;
   - envia `POST /api/auth/invitations/accept` e entra no sistema;
   - convite inválido ou expirado → orientação para pedir um novo convite.
3. **Bootstrap:** ao abrir o app, `GET /api/auth/me`. Com 401, vai para `/login?next=<rota desejada>`. O `next` segue o ADR-013 §2.6: só rotas do app ou `/questionarios/`, sem open redirect. Em `/login` com sessão válida (o `/me` renova o access se preciso), segue direto para o `next`, sem pedir senha: é o caminho de volta do `forward_auth` dos questionários.
4. **Logout** no menu do usuário: `POST /api/auth/logout` e navegação completa para `/login`, que descarta o estado em memória, inclusive o do legado (ADR-013 §2.5). A navegação acontece qualquer que seja a resposta: se outra aba já saiu, hoje a API responde `403 CSRF_INVALID`, e o usuário não pode ficar preso na tela. O fim de sessão (`session:ended`) faz o mesmo.
5. **Shell em React** (ADR-013 §2.3):
   - layout, menu por escopo e menu do usuário passam para React;
   - o `shell()` do `internal.js` passa a desenhar só a área de conteúdo, num contêiner montado pelo React (`LegacyHost`);
   - a ponte `window.ZarticSession` entrega ao `can()` do legado a sessão e os escopos do `/me`, no lugar de `api('access')`;
   - as telas legadas continuam em `/#/<módulo>`, no caminho `/`. O fragmento só é lido como rota em `/`: em `/convite`, ele é o token;
   - o seletor de modo demonstração sai (ADR-013 §2.13).
6. **Autorização na UI:** use `scopes` do `/me` para mostrar ou ocultar menus e ações (`*:view` para ver e `*:edit` para ações). Isso é **só experiência**: a API continua sendo a autoridade. Em 403 da API, mostre "Você não tem permissão para esta operação." sem deslogar.
7. Remova o modo de identidade ChatGPT e qualquer texto sobre "entrar com ChatGPT".

### Testes
Playwright contra a API local com seed:
- login ok e erro;
- convite expirado;
- sessão que expira e renova de forma transparente (TTL de access curto no ambiente de teste);
- menu oculto sem escopo;
- logout.

### Critérios de aceite
- **`requestId` em "detalhes"** (ADR-013 §2.4; herdado da F02, adiamento aceito pelo mantenedor em 2026-12-13, achado 2 da [revisão independente do PR #14](../../reviews/2026-12-13-pr14-f02.md)):
  - todo aviso de erro da API em React mostra a `message` e, em "detalhes", o `requestId`, com o texto de `userMessage(error)` (`src/api/errors.ts`). Inclui os avisos de login, convite, bootstrap, logout e `403`;
  - nunca mostra stack, código interno ou corpo da resposta;
  - teste de componente: o aviso mostra a `message` e o `requestId` de um `ApiError`, e a falha de rede (`NETWORK_ERROR`) mostra o id que o cliente enviou;
  - as telas legadas que continuam depois da F03 mostram só a `message` até a F04 do módulo, que as reescreve em React. Registre no relatório quais ficaram assim.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
