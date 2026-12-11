# F08 — Corte para produção e desligamento da versão Sites

**Pré-requisitos:** B10, B11, F01–F07
**Leitura obrigatória do agente:** `SPEC.md` §11; ADR-011; `DEVELOPER.md` §7.4

---

## Prompt

Prepare e documente (em `docs/runbooks/corte.md`) o corte. Não execute ações em produção sem confirmação explícita do mantenedor.
1. **Ensaio em homologação:**
   - restaurar export do D1 → `import-d1 --dry-run` → `import-d1`;
   - relatório de validação sem divergências;
   - comparação lado a lado de 3 relatórios mensais (versão Sites × nova).
2. **Janela de corte:**
   - colocar a versão Sites em somente leitura;
   - export final do D1;
   - importação;
   - validação;
   - publicação do Compose de produção;
   - envio dos convites (`convites.csv`);
   - smoke test (login, um relatório, um upload).
3. **Rollback:** critérios objetivos (ex.: falha de login > 5%, divergência de contagem) e passos para voltar à versão Sites, que segue intacta até o aceite.
4. **Pós-corte (D+7):**
   - desligar a escrita na versão Sites;
   - revogar credenciais Auvo antigas, se trocadas;
   - remover a tabela `legacy_id_map` (migration);
   - atualizar o `SPEC.md` e os arquivos de `docs/spec/` (todos os status) e o README do repositório.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
