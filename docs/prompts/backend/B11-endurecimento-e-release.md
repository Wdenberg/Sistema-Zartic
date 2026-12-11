# B11 — Endurecimento, desempenho e release 1.0

**Pré-requisitos:** B00–B10
**Leitura obrigatória do agente:** `AGENTS.md` §6, `SPEC.md` §4, ADR-011, ADR-015

---

## Prompt

1. **Revisão de segurança** por módulo:
   - toda rota tem o menor escopo suficiente (gere uma tabela rota × escopo a partir do OpenAPI e anexe ao resumo);
   - toda consulta filtra `organization_id`;
   - nenhum segredo em log, resposta ou auditoria (busca automatizada nos logs dos testes);
   - cabeçalhos do helmet adequados para API (`Cache-Control: no-store` em respostas autenticadas);
   - limites de corpo por rota.
2. **Teste de carga** (k6 ou autocannon) nas leituras paginadas e no login, comparando com o RNF-07. Registre os resultados em `docs/perf/`.
3. **Banco:** usuário de aplicação sem `UPDATE`/`DELETE` em `audit_log` (migration de `GRANT`/`REVOKE` ou script de provisionamento).
4. **Backup conjunto banco + uploads (RNF-09, ADR-015):** `deploy/backup.sh` com restauração documentada.
   - No mesmo ciclo diário: primeiro o `pg_dump`, logo depois a cópia do volume `uploads-data` (`/data/uploads`), por exemplo com `tar` num container temporário que monta o volume como somente leitura. Nessa ordem, todo registro do dump tem o arquivo na cópia, porque o arquivo é gravado antes da linha em `process_files`.
   - Os dois artefatos levam o mesmo carimbo de data, retenção de 14 dias e cópia fora do servidor. A cópia dos arquivos preserva dono e permissões (`node`, `0700`/`0600`).
   - Teste de restauração mensal dos dois juntos, num ambiente separado: restaura o dump e o volume, sobe a API e confere que todo `process_files.object_key` existe no volume. Documente o resultado.
5. **Alerta de disco:** monitore o espaço livre do disco que hospeda os volumes Docker (`uploads-data` e `postgres-data`) e o diretório de backups. Use aviso em 80% e crítico em 90%, com o canal de alerta da empresa (cron + script, `node_exporter` ou o agente de monitoramento disponível). Registre no `DEVELOPER.md` o crescimento observado. Volume acima da capacidade do servidor é gatilho de mudança para S3 (ADR-015, `DEVELOPER.md` §7.5).
6. **Deploy:** `deploy/Caddyfile` (TLS, HSTS, roteamento `/api` e front, `/docs` e `/metrics` só da rede interna) e `deploy/compose.prod.yml`. Roteiro em `DEVELOPER.md` §7.4 validado ponta a ponta.
   - **Regra: nunca servir `/data/uploads` pelo proxy.** O volume `uploads-data` é montado **só** no serviço `api`; nem o proxy nem o front o montam, e não há `file_server`/`root`/`alias` apontando para ele. Todo download passa por `GET /api/processes/files/{fileId}`, com escopo e organização.
   - Inclua um teste no roteiro: `curl` em `/uploads/...`, `/data/uploads/...` e numa chave real fora de `/api` → 404 do front, nunca o arquivo.
7. **CI** (GitHub Actions ou equivalente): install com lockfile congelado, typecheck, lint, test, `drizzle-kit check`, build da imagem, varredura de dependências (`pnpm audit --prod`).
8. **Retenção de logs (RNF-14):** garanta os 30 dias de retenção dos logs de aplicação.
   - Hoje o `docker-compose.yml` só limita o **tamanho** (driver `local`, `max-size`/`max-file`), não a idade.
   - Escolha e documente uma das opções: coletor com retenção configurada (ex.: Loki/Promtail ou o agente de logs da nuvem) **ou** logrotate no servidor, aplicado aos logs exportados dos containers.
   - Inclua a configuração em `deploy/` e o roteiro no `DEVELOPER.md`.
   - Confira que nenhum log contém e-mail completo (busca automatizada do item 1).
9. Atualize os status ✅/🔧/📋 do `SPEC.md` e dos arquivos de `docs/spec/`.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
