# ADR-004 — Sessão com JWT de acesso curto e refresh token opaco rotativo em cookies HttpOnly

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | [ADR-003](003-autenticacao-email-senha-convite.md) · [ADR-005](005-csrf-cors-mesma-origem.md) · `SPEC.md` §8.2, RN-07–08, RNF-03 |

## 1. Contexto
O requisito pede JWT com access token curto e refresh token longo, ambos em cookies seguros, com renovação e revogação explícitas. O front atual monta HTML com `innerHTML` extensivamente, então tokens acessíveis ao JavaScript ficariam expostos a XSS.

## 2. Decisão
**O access token é um JWT HS256 de 15 min; o refresh token é um valor opaco de 256 bits, rotacionado a cada uso; ambos ficam em cookies `HttpOnly; Secure; SameSite=Strict`.**

| | Access | Refresh |
|---|---|---|
| Formato | JWT HS256 (`jose`), claims `sub`, `org`, `pv`, `sid`, `jti`, `iss`, `aud` | Opaco, aleatório; banco guarda só SHA-256 |
| Duração | 15 min | 14 dias deslizantes, teto absoluto de 30 dias por sessão |
| Cookie | `__Host-zartic_at`, `Path=/` | `__Secure-zartic_rt`, `Path=/api/auth` |

- **Rotação:** cada `POST /api/auth/refresh` invalida o token usado e emite outro na mesma família (`family_id` = sessão).
- **Detecção de reuso:** token já rotacionado reapresentado após 10 s revoga a família inteira e é auditado. Dentro dos 10 s, é tratado como corrida entre abas (`409`, `reason: refresh_race`).
- **Revogação imediata do access token:**
  - logout, reuso e suspensão gravam `session-revoked:{sid}` no Redis (TTL = vida do access);
  - mudança de permissão ou status incrementa `permission_version`, e um token com `pv` antigo recebe `401 TOKEN_EXPIRED`, o que força o refresh.
- O principal (status, permissões, versão) fica em cache por 60 s (ADR-009) para não consultar o banco a cada requisição.
- Em HTTP local os prefixos `__Host-`/`__Secure-` são removidos; em produção, `Secure` é obrigatório e validado no boot.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **JWT curto + refresh opaco rotativo (escolhida)** | Atende ao requisito; revogação efetiva; refresh nunca viaja em chamadas de negócio | Mais peças (família, cache de revogação) | — |
| Sessão server-side com ID opaco | Revogação trivial | Consulta ao store em toda requisição; não atende "JWT" | Requisito |
| Refresh também em JWT | Sem consulta no refresh | Revogação exige lista negra; sem detecção de reuso simples | Segurança inferior |
| Tokens em `localStorage` | Sem CSRF | Roubo via XSS | Requisito de `HttpOnly` |
| EdDSA/RS256 | Chave pública verificável por terceiros | Ninguém além da API verifica | HS256 basta; reavaliar se houver outro verificador |

## 4. Consequências
**Positivas:** roubo de access token tem janela de no máximo 15 min; roubo de refresh é detectado no primeiro uso concorrente; a suspensão vale na próxima requisição.

**Negativas:** o front precisa tratar `401 TOKEN_EXPIRED` com refresh serializado e repetir a chamada; trocar `JWT_SECRET` derruba todas as sessões.

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Redis fora do ar → marca de revogação perdida | Baixa | Médio | Access curto; `permission_version` no banco; refresh revogado no PostgreSQL |
| Vazamento de `JWT_SECRET` | Baixa | Alto | Fora do repositório e da imagem; rotação documentada |

## 5. Implementação e verificação
- `infra/crypto/tokens.ts`, `infra/http/cookies.ts`, `modules/auth/*`, tabela `refresh_tokens`.
- Testes: rotação, reuso revoga a família, janela de corrida, sessão expirada, `pv` divergente, suspensão.
