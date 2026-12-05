# ADR-005 — Proteger contra CSRF com SameSite=Strict, checagem de Origin e double-submit assinado; CORS desligado por padrão

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | [ADR-004](004-sessao-jwt-refresh-cookies.md) · [ADR-011](011-implantacao-servidor-empresa.md) · `SPEC.md` §8.2 |

## 1. Contexto
Com credenciais em cookies, o navegador as envia automaticamente, e qualquer site poderia induzir requisições (CSRF). Front e API rodam no mesmo domínio (ADR-011), então não há chamada entre origens legítima.

## 2. Decisão
**Aplicamos três camadas contra CSRF e mantemos CORS desligado, com allowlist explícita como única exceção.**

1. **`SameSite=Strict`** em todos os cookies de sessão.
2. **Origin/Referer:** todo método não seguro (`POST/PUT/PATCH/DELETE`) autenticado por cookie exige `Origin` (ou `Referer`) igual a `PUBLIC_APP_URL` ou a uma origem de `CORS_ORIGINS`. Vale também para as rotas públicas de login e convite (evita *login CSRF*).
3. **Double-submit assinado (OWASP):**
   - cookie `__Host-zartic_csrf` (legível pelo JS) com valor `nonce.HMAC(sessionId.nonce)`;
   - o front reenvia o valor no header `X-CSRF-Token`;
   - a API exige header igual ao cookie e, com sessão autenticada, HMAC válido para a sessão;
   - `refresh` e `logout` exigem o double-submit mesmo sendo públicos.
- Requisições com `Authorization: Bearer` (contas de serviço) não usam cookies e ficam fora do CSRF.
- **CORS:** sem cabeçalhos CORS por padrão. Se `CORS_ORIGINS` for definido, usar allowlist exata, `credentials: true` e nunca `*`.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **3 camadas (escolhida)** | Defesa em profundidade; independe de um único mecanismo do navegador | Front envia um header extra | — |
| Só SameSite | Simples | Navegadores antigos/exceções; subdomínios irmãos | Insuficiente sozinho |
| Synchronizer token em sessão server-side | Forte | Exige estado por sessão | Double-submit assinado é equivalente sem estado |
| API em domínio separado com CORS | Separa hospedagem | Cookies cross-site, `SameSite=None`, bloqueio de terceiros | Contraria ADR-011 |

## 4. Consequências
**Positivas:** CSRF bloqueado mesmo se uma camada falhar; nenhuma superfície CORS.

**Negativas:** o front precisa enviar `X-CSRF-Token`; em dev o front deve usar proxy para `/api` (mesma origem).

## 5. Implementação e verificação
- `infra/http/csrf.ts` e o hook em `modules/access/guard.plugin.ts`.
- Testes de integração: POST sem Origin → 403 `ORIGIN_NOT_ALLOWED`; sem header ou com HMAC de outra sessão → 403 `CSRF_INVALID`.
- **Reavaliar** se surgir cliente legítimo em outra origem (app mobile, parceiro): usar contas de serviço ou um ADR específico.
