# B11 — Endurecimento, desempenho e release 1.0

**Pré-requisitos:** B00–B10
**Leitura obrigatória do agente:** `AGENTS.md` §6, `SPEC.md` §4, ADR-011

---

## Prompt

1. **Revisão de segurança** por módulo:
   - toda rota tem o menor escopo suficiente (gere uma tabela rota × escopo a partir do OpenAPI e anexe ao resumo);
   - toda consulta filtra `organization_id`;
   - nenhum segredo em log, resposta ou auditoria (busca automatizada nos logs dos testes);
   - cabeçalhos do helmet adequados para API (`Cache-Control: no-store` em respostas autenticadas);
   - limites de corpo por rota.
2. **Teste de carga** (k6 ou autocannon) nas leituras paginadas e no login, comparando com o RNF-07. Registre os resultados em `docs/perf/`.
3. **Banco:**
   - usuário de aplicação sem `UPDATE`/`DELETE` em `audit_log` (migration de `GRANT`/`REVOKE` ou script de provisionamento);
   - script de backup/restauração (`deploy/backup.sh`) com teste de restauração documentado.
4. **Deploy:** `deploy/Caddyfile` (TLS, HSTS, roteamento `/api` e front, `/docs` e `/metrics` só da rede interna) e `deploy/compose.prod.yml`. Roteiro em `DEVELOPER.md` §7.4 validado ponta a ponta.
5. **CI** (GitHub Actions ou equivalente): install com lockfile congelado, typecheck, lint, test, `drizzle-kit check`, build da imagem, varredura de dependências (`pnpm audit --prod`).
6. Atualize os status ✅/🔧/📋 do `SPEC.md`.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
