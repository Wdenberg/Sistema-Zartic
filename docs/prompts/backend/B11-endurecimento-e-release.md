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
6. **Retenção de logs (RNF-14):** garanta os 30 dias de retenção dos logs de aplicação.
   - Hoje o `docker-compose.yml` só limita o **tamanho** (driver `local`, `max-size`/`max-file`), não a idade.
   - Escolha e documente uma das opções: coletor com retenção configurada (ex.: Loki/Promtail ou o agente de logs da nuvem) **ou** logrotate no servidor, aplicado aos logs exportados dos containers.
   - Inclua a configuração em `deploy/` e o roteiro no `DEVELOPER.md`.
   - Confira que nenhum log contém e-mail completo (busca automatizada do item 1).
7. Atualize os status ✅/🔧/📋 do `SPEC.md`.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
