# ADR-003 — Autenticar por e-mail e senha (argon2id) com entrada exclusiva por convite

| Campo | Valor |
|---|---|
| **Status** | Aceito · **parcialmente substituído pelo [ADR-016](016-recuperacao-de-acesso-pelo-operador.md)** na recuperação de acesso (o operador reemite o link pelo CLI `user:reinvite`, inclusive para usuário ativo e para o proprietário) |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | [ADR-004](004-sessao-jwt-refresh-cookies.md) · `SPEC.md` RF-01–08, RN-01–02, RN-09, RNF-02, RNF-04 |

## 1. Contexto
Hoje a identidade vem do login ChatGPT injetado pela hospedagem Sites. Fora dela é preciso autenticação própria. Nem todos os colaboradores têm conta corporativa Google/Microsoft. O cadastro já funciona "por e-mail pré-autorizado pelo administrador", sem autocadastro.

## 2. Decisão
**Usuários autenticam com e-mail e senha, a senha é armazenada com argon2id e a conta só é criada por convite do administrador.**

- **argon2id** com m = 64 MiB, t = 3, p = 1 (acima do mínimo OWASP). Rehash automático no login quando os parâmetros mudarem.
- **Política de senha (NIST 800-63B):**
  - 10 a 128 caracteres, sem regras arbitrárias de composição;
  - bloqueia senhas triviais ou repetitivas e senhas que contenham o e-mail.
- **Convite:**
  - o administrador cadastra nome, e-mail e permissões, e o usuário fica `invited`;
  - gera-se um token aleatório de 256 bits, guardado só como SHA-256, válido por 72 h e de uso único;
  - o link é `${PUBLIC_APP_URL}/convite#token=…` (fragmento, para não chegar a servidores nem logs);
  - reemitir um convite revoga o anterior.
- **Aceite:** o usuário define a senha, a conta fica `active` e a sessão já começa.
- **Anti-enumeração:** a mensagem de falha é sempre a mesma; existe uma verificação argon2 "falsa" quando o e-mail não existe, para igualar o tempo de resposta.
- **Força bruta:** 5 falhas bloqueiam a conta por 15 min, mais rate limit de 10/min nas rotas de credencial.
- O e-mail é único no sistema, em minúsculas e imutável.
- O proprietário inicial é criado por CLI (`owner:create`), que imprime o link de convite. Nenhuma senha passa por linha de comando.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **E-mail + senha + convite (escolhida)** | Independente de provedor; controle total | Gestão de senhas própria | — |
| OIDC (Google/Microsoft) | Sem senha local, MFA do provedor | Nem todos têm conta corporativa; dependência externa | Decisão do proprietário |
| Link mágico por e-mail | Sem senha | Exige SMTP confiável desde o dia 1; sessão depende da caixa de e-mail | Infra de e-mail ainda inexistente |
| bcrypt | Difundido | Limite de 72 bytes, sem resistência a memória | argon2id é a recomendação atual |

## 4. Consequências
**Positivas:** sem dependência externa para entrar; o administrador controla quem acessa.

**Negativas:** sem "esqueci minha senha" na v1 (o administrador reemite o convite); argon2 consome CPU e memória por login (aceitável no volume interno).

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Link de convite vazado | Baixa | Alto | 72 h, uso único, revogável, auditado |
| Senha fraca reutilizada | Média | Médio | Política mínima; avaliar checagem contra senhas vazadas (k-anonymity) e 2FA se houver exposição externa |

## 5. Implementação e verificação
- `infra/crypto/password.ts`, `modules/auth/auth.service.ts`, tabelas `users` e `user_invitations`.
- Testes: falha genérica, bloqueio após 5 tentativas, convite expirado/usado/revogado, rehash.
- **Reavaliar** ao adotar SSO corporativo ou expor o sistema fora da rede da empresa (2FA).
