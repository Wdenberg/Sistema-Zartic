# F09 — Telas do catálogo (produtos, fornecedores, categorias)

**Pré-requisitos:** B12 e F02/F03 concluídos
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` §§2, 3.1, 7; ADR-013

---

## Prompt

Implemente o módulo `apps/web/src/modules/catalog/` seguindo o ADR-013 e os padrões das telas já migradas:
- **Produtos:** busca (com atraso para não chamar a API a cada tecla), filtros por categoria, fornecedor e ativo, lista paginada; formulário com categoria principal + demais categorias (a principal sempre entre elas) e a lista de ofertas por fornecedor, com preço editável e link para o histórico.
- **Fornecedores** e **Categorias:** lista + formulário; categorias com reordenação acessível por teclado.
- Valores monetários sempre em centavos no estado e na API, exibidos com `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`. Entrada de preço aceita `1.234,56`.
- Menus e ações conforme os escopos `catalog:view`/`:edit`. Desativar, nunca apagar.
- Estados de carregamento, vazio e erro; 409 de revisão sem perder o que foi digitado.
- Testes Vitest das funções de dinheiro e Playwright do fluxo: criar fornecedor → produto com duas ofertas → alterar preço → ver histórico.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
