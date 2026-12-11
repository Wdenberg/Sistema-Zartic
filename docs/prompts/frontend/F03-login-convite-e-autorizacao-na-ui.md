# F03 — Telas de login e convite, logout e autorização na interface

**Pré-requisitos:** F02 e B01
**Leitura obrigatória do agente:** `docs/spec/identidade.md` (RF-01–06, RN-09 e endpoints de autenticação), `SPEC.md` §8.2; ADR-003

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
3. **Bootstrap:** ao abrir o app, `GET /api/auth/me`. Com 401, vai para `/login` preservando a rota desejada (só caminhos internos, sem open redirect).
4. **Logout** no menu do usuário: `POST /api/auth/logout`, limpa o estado e volta ao login.
5. **Autorização na UI:** use `scopes` do `/me` para mostrar ou ocultar menus e ações (`*:view` para ver e `*:edit` para ações). Isso é **só experiência**: a API continua sendo a autoridade. Em 403 da API, mostre "Você não tem permissão para esta operação." sem deslogar.
6. Remova o modo de identidade ChatGPT e qualquer texto sobre "entrar com ChatGPT".

### Testes
Playwright contra a API local com seed:
- login ok e erro;
- convite expirado;
- sessão que expira e renova de forma transparente (TTL de access curto no ambiente de teste);
- menu oculto sem escopo;
- logout.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
