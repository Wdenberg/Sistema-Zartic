# ADR-011 — Implantar front e API no servidor da empresa, na mesma origem, com Docker Compose e proxy reverso TLS

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | [ADR-005](005-csrf-cors-mesma-origem.md) · `DEVELOPER.md` §7.4 · `SPEC.md` RNF-01, RNF-08–09, RNF-13 |

## 1. Contexto
Decisão do proprietário: front e backend rodam no servidor da empresa e, no futuro, na nuvem. Cookies seguros e a política de CSRF ficam muito mais simples quando front e API compartilham a origem.

## 2. Decisão
**Front e API são servidos sob um único domínio (ex.: `https://zartic360.<empresa>`), atrás de um proxy reverso com TLS, e orquestrados por Docker Compose.**

- **Proxy reverso** (Caddy recomendado, pelo TLS automático; Nginx/Traefik aceitos):
  - termina o TLS e envia HSTS;
  - roteia `/api/*`, `/health/*` e `/docs*` para a API e o resto para o front;
  - restringe `/docs` e `/metrics` à rede interna;
  - repassa `X-Forwarded-For` e `X-Request-Id`.
- **Certificado:** ACME (Let's Encrypt) se houver DNS público; caso contrário, CA interna da empresa instalada nas estações.
- **Compose de produção:** `api`, `web`, `postgres`, `redis` e o proxy. MinIO só se o armazenamento for local (ADR-010).
  - Volumes persistentes para PostgreSQL e Redis;
  - `restart: unless-stopped`; healthchecks;
  - containers sem root, com sistema de arquivos somente leitura onde possível.
- **API:** `TRUST_PROXY` restrito ao IP/rede do proxy; PostgreSQL e Redis **sem portas expostas** fora da rede Docker.
- **Implantação:**
  1. build da imagem com tag SemVer;
  2. backup do banco;
  3. `migrate`;
  4. `up -d api`;
  5. checar `/health/ready`.
  Rollback = imagem anterior (as migrations são compatíveis com a versão anterior, ver ADR-002).
- **Backups:** `pg_dump` diário com retenção de 14 dias, cópia fora do servidor e teste de restauração mensal.
- **Nuvem (futuro):** a mesma imagem; PostgreSQL e Redis gerenciados; segredos num gerenciador; reavaliar via novo ADR.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Mesma origem + Compose (escolhida)** | Cookies `SameSite=Strict` sem CORS; operação simples | Servidor único sem alta disponibilidade | — |
| API em subdomínio separado | Separação | CORS + cookies entre origens; CSRF mais difícil | Sem benefício aqui |
| Kubernetes | HA, escala | Complexidade operacional para uma equipe pequena | Prematuro |
| Front nos Sites + API na empresa | Front sem mudança de hospedagem | Cookies cross-site e bloqueio de terceiros; identidade dividida | Inviável com cookies seguros |

## 4. Consequências
**Positivas:** a configuração de segurança mais simples possível; portabilidade para a nuvem.

**Negativas:** ponto único de falha; a equipe cuida de SO, TLS, backups e atualizações.

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Falha de hardware/disco | Média | Alto | Backups externos testados; plano de nuvem |
| Certificado expirado | Baixa | Alto | Renovação automática (Caddy/ACME) + alerta |

## 5. Implementação e verificação
- `docker-compose.yml`, `apps/api/Dockerfile`, configuração do proxy versionada em `deploy/`.
- **B11 (2026-12-11):** `deploy/Caddyfile` e `deploy/compose.prod.yml`, com roteiro no `DEVELOPER.md` §7.4 a §7.9. Detalhes da implementação, sem mudar a decisão:
  - o front é um build estático (F01) servido pelo próprio Caddy (`file_server`, pasta `WEB_ROOT` somente leitura), sem um serviço `web` separado;
  - o proxy fala com a API numa rede própria (`edge`), com IP fixo, e esse IP é o `TRUST_PROXY`. Só o proxy publica portas;
  - a API conecta ao banco com um papel sem DDL e sem `UPDATE`/`DELETE` na auditoria; as migrations rodam com o dono das tabelas, num serviço `migrate` à parte;
  - o backup copia o banco e o volume de uploads juntos (ADR-015), e os logs ficam 30 dias no journald (RNF-14).
- **Reavaliar** ao exigir alta disponibilidade, expor o sistema na internet ou migrar para a nuvem.
