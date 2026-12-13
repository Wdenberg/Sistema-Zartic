# ADR-018 — Exigir o CSRF em refresh e logout só quando há cookie de refresh

| Campo | Valor |
|---|---|
| **Status** | Proposto |
| **Data** | 2026-12-13 |
| **Decisores** | Mantenedor do repositório (aprovação pendente; backlog de prioridade baixa em `docs/TAREFAS-RESTANTES.md`) |
| **Relacionados** | [ADR-004](004-sessao-jwt-refresh-cookies.md) · [ADR-005](005-csrf-cors-mesma-origem.md) §2.3, **que esta proposta altera** · [ADR-013](013-estrategia-frontend.md) §2.4 · `SPEC.md` §8.2 e §8.3 · `docs/spec/identidade.md` (endpoints de autenticação) · [revisão independente do PR #14](../reviews/2026-12-13-pr14-f02.md), achado 1 |

## 1. Contexto

`POST /api/auth/refresh` e `POST /api/auth/logout` são rotas públicas com double-submit obrigatório (`publicRoute({ csrf: true })`). O ADR-005 §2.3 diz: "`refresh` e `logout` exigem o double-submit mesmo sendo públicos".

**Quando o navegador não tem sessão,** a API responde `403 CSRF_INVALID`, um erro de segurança, para uma situação comum: não há sessão. Isso acontece, por exemplo, depois do logout feito em outra aba, que apaga os cookies, ou depois que a sessão venceu.
- O cliente do front precisa adivinhar: um `403 CSRF_INVALID` no refresh, sem o cookie CSRF, passa a significar "a sessão acabou" (`SPEC.md` §8.2, passo 5, correção `b78292f`). Antes dessa correção, a aba ficava presa na mensagem "Falha na verificação de segurança da requisição".
- O "Sair" de uma aba antiga recebe `403`, e a F03 precisa navegar para o login qualquer que seja a resposta.
- Cada refresh assim consome uma das 10 tentativas por minuto por IP do refresh.

**O serviço já trata a falta do cookie:**
- `refresh(undefined)` responde `401 UNAUTHENTICATED`, e a rota limpa os cookies;
- `logout(undefined)` não tem o que revogar, e a rota responde `204` e limpa os cookies.

Hoje o guard recusa a requisição antes de chegar ao serviço.

## 2. Decisão

**Em `POST /api/auth/refresh` e `POST /api/auth/logout`, o double-submit só é exigido quando a requisição traz o cookie de refresh.**

- **Sem o cookie de refresh:**
  - refresh → `401 UNAUTHENTICATED`, com os cookies limpos;
  - logout → `204`, com os cookies limpos e sem auditoria (nada é revogado).
- **Com o cookie de refresh:** nada muda. Header ausente ou diferente do cookie → `403 CSRF_INVALID`.
- **Também não mudam:**
  - a checagem de Origin (ADR-005 §2.2), que continua recusando qualquer método não seguro de outra origem, com ou sem cookie;
  - o `SameSite=Strict`;
  - os limites por IP das duas rotas.
- **Por que o cookie de refresh, e não o cookie CSRF:** as duas rotas agem só sobre o cookie de refresh (o refresh o rotaciona, e o logout revoga a família dele). Sem ele, não há sessão que um CSRF possa usar. O cookie CSRF é legível por script e poderia ser apagado com o refresh ainda presente; usá-lo como condição deixaria a dispensa nas mãos de um script.

**Por que não afrouxa a proteção:** o CSRF impede que outro site aja com as credenciais que o navegador da vítima manda sozinho. Sem o cookie de refresh, a requisição não carrega credencial para essas rotas. O que ela consegue é um `401` ou um `204` com cookies expirados, e uma origem estranha continua barrada pela checagem de Origin.

**Conflito com regras aceitas:**
- altera o ADR-005 §2.3. Se aceito, o ADR-005 passa a "Aceito · §2.3 alterado pelo ADR-018", e o índice de `docs/ADR/README.md` acompanha;
- o `AGENTS.md` §2.1 proíbe afrouxar o CSRF. A aceitação deste ADR é a decisão explícita do mantenedor, e o `AGENTS.md` §2.1 passa a citar esta exceção no mesmo PR.

## 3. Alternativas consideradas

| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **CSRF só com cookie de refresh (esta proposta)** | Resposta correta para "sem sessão"; o front para de interpretar `403` como fim de sessão; o "Sair" de uma aba antiga responde `204` | Uma condição a mais no guard; a tabela rota × escopo precisa mostrar "CSRF com sessão" | — |
| Manter como está | Nenhuma mudança na regra de segurança | `403` de segurança para a falta de sessão; cada cliente precisa conhecer o desvio; gasta a cota do refresh | É a situação atual. O front já convive com ela (`b78292f`, F03), por isso a prioridade é baixa |
| Trocar todo `CSRF_INVALID` do refresh por `401` | Simples | Mistura falha real de CSRF com falta de sessão e esconde ataques no log | Perde o sinal de segurança |
| Condicionar ao cookie CSRF, e não ao de refresh | Mesma condição que o front usa | O cookie CSRF é legível e apagável por script, e as rotas agem sobre o de refresh | Ver §2 |
| Tirar o CSRF do logout de vez | Logout sempre responde `204` | Tira uma das três camadas do ADR-005 numa rota que age sobre a sessão. Se a checagem de Origin falhar (por exemplo, `CORS_ORIGINS` amplo demais), outro site consegue encerrar a sessão do usuário | Sem ganho que justifique |

## 4. Consequências

**Positivas**
- A falta de sessão recebe a resposta certa (`401`/`204`), e o `403 CSRF_INVALID` volta a significar só falha de CSRF.
- O ramo do cliente que trata `403 CSRF_INVALID` sem cookie como fim de sessão vira só uma rede de segurança.

**Negativas / custos aceitos**
- Uma regra de CSRF condicional, que precisa de teste para não virar "CSRF opcional".

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| A condição dispensar o CSRF com o cookie presente (erro de nome do cookie, prefixo `__Secure-`) | Baixa | Alto | Teste de integração com o cookie de refresh e sem header → `403 CSRF_INVALID`, nos dois nomes (HTTP e HTTPS) |
| Outra rota pública copiar a opção sem precisar | Baixa | Médio | A opção só vale para rotas sob `/api/auth`, conferida pelo teste `route-access` |

## 5. Implementação e verificação

Só depois da aprovação, numa branch própria a partir da `Developer`:
- **Código:** opção em `publicRoute` que exige o CSRF só quando o cookie de refresh está presente (`modules/access/guard.plugin.ts`), aplicada às duas rotas em `auth.routes.ts`. A `AccessDescription` e o `docs/security/rotas-escopos.md` mostram "CSRF com sessão".
- **Testes de integração (`auth-flow`):**
  - sem cookies → refresh `401 UNAUTHENTICATED` e logout `204`;
  - com cookie de refresh e sem header → `403 CSRF_INVALID`;
  - header diferente do cookie → `403`;
  - outra origem, sem cookie → `403 ORIGIN_NOT_ALLOWED`;
  - o limite por IP continua contando.
- **Documentação:**
  - `SPEC.md` §8.2 e §8.3 e `docs/spec/identidade.md` (endpoints: "público + CSRF com sessão");
  - OpenAPI, `apps/api/openapi.json` e `apps/web/src/api/schema.d.ts` regenerados;
  - ADR-005 com o status atualizado; `AGENTS.md` §2.1 com a exceção; fragmento do changelog.
- **Revisão independente** (autenticação, `DEVELOPER.md` §7.3).
- O front não precisa mudar.

## 6. Referências

- OWASP Cross-Site Request Forgery Prevention Cheat Sheet (double-submit cookie; checagem de Origin).
- `apps/api/src/modules/auth/auth.service.ts` (`refresh`, `logout`) e `auth.routes.ts`, na `Developer` em `0aae775`.
