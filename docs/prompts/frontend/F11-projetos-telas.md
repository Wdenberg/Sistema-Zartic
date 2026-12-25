# F11 — Área de projetos e tela do projeto

**Pré-requisitos:** B14 e F09
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` RF-120–127, RN-120–132, §7

---

## Prompt

Implemente `apps/web/src/modules/projects/`:
1. **Área de Projetos:** busca; lista com número (`2026-001`), nome, cliente, status, data e subtotais; ações por linha (Abrir; Apagar só em rascunho, com confirmação explícita; Arquivar); "Iniciar projeto"; filtro de arquivados; carregamento progressivo.
2. **Tela do projeto:**
   - dados do cliente (vínculo opcional com cliente cadastrado, preenchendo os campos);
   - grade agrupada pela **categoria principal**, colunas: Incluir, Descrição, Fornecedor (seletor com o preço de cada oferta, a mais barata indicada), Quantidade, Valor unitário (editável em rascunho; mostra o preço de catálogo ao lado quando diferente), Valor total, Gold, Premium;
   - busca de produtos (`product-search`) e filtro "só incluídos"; grupos recolhíveis;
   - **rodapé fixo com Subtotal Gold e Subtotal Premium**, recalculados em centavos inteiros a cada mudança (o valor oficial é o da API depois de salvar);
   - validação na tela: quantidade inteira de 1 a 100.000; item incluído sem Gold nem Premium mostra erro e bloqueia o Salvar.
3. **Estado e botões:**
   - *dirty state* em dados e grade;
   - **Próxima** e **Exportar** desabilitados sem salvar ou com alterações pendentes, com dica do motivo;
   - confirmação ao sair com alterações pendentes;
   - Atualizar preços (rascunho), mostrando o que mudou e os itens sem oferta ativa;
   - Finalizar / Reabrir (com justificativa);
   - projeto finalizado em somente leitura;
   - 409 de revisão sem perder a grade editada.
4. **Exportar:** menu com PDF Gold, PDF Premium e Excel interno; baixar o arquivo; listar as exportações feitas.
5. Testes: Vitest dos cálculos e da regra de *dirty state*; Playwright do fluxo completo (criar → incluir itens nos dois pacotes → salvar → exportar os dois PDFs → finalizar → reabrir).

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
