# F08 — Entrada em produção

> **Escopo revisto em 2026-12-23:** a versão Sites nunca foi usada. Saíram a migração do D1, a comparação lado a lado e o desligamento da versão antiga.

**Pré-requisitos:** B11, F01–F07 e o robô de recrutamento adaptado ao contrato novo
**Leitura obrigatória do agente:** ADR-011; `DEVELOPER.md` §7.4, §7.7 e §7.8; `docs/TAREFAS-RESTANTES.md` seção 5

---

## Prompt

Prepare e documente (em `docs/runbooks/entrada-em-producao.md`) a entrada em produção. Não execute ações no servidor sem confirmação explícita do mantenedor.
1. **Antes:**
   - pendências do servidor resolvidas (painel, seção 5), com a cópia do backup fora do servidor e o canal de alerta;
   - relatório mensal de 3 clientes conferido com o painel do Auvo;
   - decidir se a instalação de teste vira a definitiva ou se o servidor recomeça do zero.
2. **Entrada em produção:**
   - release `Developer` → `main` com a tag, e implantação dessa tag;
   - sincronização das competências necessárias;
   - convites da equipe pela Administração;
   - smoke test, mais login, um relatório e um anexo.
3. **Rollback:** critérios objetivos (ex.: falha de login > 5%, divergência de contagem) e passos para voltar à versão anterior ou restaurar o backup.
4. **Depois (D+7):**
   - conferir backups, disco, logs e alertas da semana;
   - atualizar o `SPEC.md`, os arquivos de `docs/spec/` (todos os status) e o README do repositório.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
