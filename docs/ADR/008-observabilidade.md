# ADR-008 — Observar a API com logs estruturados (pino), correlation ID, métricas Prometheus e healthchecks

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-02 |
| **Decisores** | Proprietário Zartic (produto), arquiteto responsável |
| **Relacionados** | `SPEC.md` §10, RF-90–91, RNF-10 |

## 1. Contexto
A versão atual usa `console.error` pontual, sem correlação entre requisições, métricas ou healthchecks. Em servidor próprio, a equipe precisa diagnosticar falhas (especialmente da integração Auvo) e monitorar a disponibilidade.

## 2. Decisão
**Usamos pino (JSON) com correlation ID por requisição, `prom-client` para métricas em `/metrics` e dois healthchecks (`/health/live` e `/health/ready`).**

- **Logs:**
  - JSON em stdout; `request.log` nas rotas e logger injetado nos services; `console.*` proibido;
  - redação de `authorization`, `cookie`, `set-cookie`, `password`, `token`, `apiKey`, `apiToken`;
  - após autenticar, cada linha leva `actor`.
- **Correlation ID:** `X-Request-Id` aceito se válido (8–64 caracteres `[A-Za-z0-9._:-]`), senão UUID. É devolvido na resposta, propagado por `AsyncLocalStorage` à auditoria e às chamadas Auvo, e aparece no envelope de erro (`requestId`).
- **Métricas:** latência HTTP por rota/método/status, requisições e latência ao Auvo por recurso/status, operações de cache e métricas padrão do processo. `/metrics` é protegido por `METRICS_TOKEN` quando definido.
- **Health:** `live` responde se o processo está de pé; `ready` checa PostgreSQL, Redis e storage, com 503 se algum falhar. Usados pelo Docker Compose e pelo proxy.
- OpenTelemetry (tracing distribuído) fica para quando houver mais de um serviço.

## 3. Alternativas consideradas
| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **pino + Prometheus (escolhida)** | Nativo no Fastify, baixo custo, padrão de mercado | Exige coletor (Prometheus/Grafana/Loki) para visualizar | — |
| winston | Flexível | Mais lento, não integrado ao Fastify | Sem vantagem |
| APM SaaS | Pronto para usar | Custo; dados saem do servidor da empresa | Prematuro |
| OpenTelemetry completo agora | Tracing ponta a ponta | Complexidade com um único serviço | Prematuro |

## 4. Consequências
**Positivas:** qualquer erro reportado pelo usuário é rastreável pelo `requestId`; a degradação do Auvo fica visível em métricas.

**Negativas:** é preciso montar a coleta no servidor (sugestão: Prometheus + Grafana + Loki no mesmo Compose de monitoramento).

## 5. Implementação e verificação
- `infra/observability/*`. Testes: `X-Request-Id` válido propagado e inválido substituído; `/health/ready` 503 com dependência fora.
