# B12 — Catálogo: fornecedores, categorias, produtos e ofertas

**Pré-requisitos:** nenhum (primeira tarefa da feature)
**Leitura obrigatória do agente:** `AGENTS.md`, `docs/spec/catalogo-projetos.md` §§1–2, 3.1 (RF-101–106), 4.1, 5, 6.1, 6.5; ADR-002, 006, 007, 012

---

## Prompt

1. **Especificação no lugar:** se o `SPEC.md` estiver dividido por módulo, mantenha `docs/spec/catalogo-projetos.md` como arquivo e adicione-o ao índice. Se não estiver, integre o conteúdo como nova seção, preservando os IDs `RF-1xx`/`RN-1xx`. Registre a feature no changelog "Não lançado".
2. **Permissões:** adicione os módulos `catalog` e `projects` à matriz (`permissions.ts`), com os escopos do §2. Migration que grava `none` para todos os usuários existentes. Teste: nenhum usuário existente ganha acesso; o proprietário tem todos os escopos.
3. **Schema e migration** das tabelas `suppliers`, `categories`, `products`, `product_categories`, `supplier_offers`, `offer_price_history` (§5), seguindo as convenções: FKs compostas com `organization_id`, checks e índices descritos. O seed de categorias (CFTV, INFRA) é feito por organização, criado junto com a organização e por uma migration de dados para as existentes. Não crie ainda as tabelas de importação nem de projetos.
   - Índice de busca por nome: proponha `pg_trgm` no resumo, mas implemente com `ILIKE` + índice comum nesta tarefa. A extensão só entra com aprovação.
4. **Módulo `src/modules/catalog/`** com as rotas do §6.1, exceto as de importação:
   - fornecedores, categorias, produtos (com `primaryCategoryId` e `categoryIds`), ofertas;
   - histórico de preço paginado.
   - RN-103: a categoria principal precisa estar entre as categorias do produto (400).
   - RN-104: nada se apaga; desativar via `PATCH`.
   - RN-105: valores monetários em centavos inteiros na API. Converter para `numeric` **sem passar por float** (string ↔ centavos em `shared/money.ts`, com testes de borda: 0, 1, 99, 100000000, arredondamento proibido).
   - RN-106: toda mudança de preço grava histórico na mesma transação.
   - Auditoria do §6.5.
5. **Testes:**
   - unitários de `money.ts` e das regras;
   - integração: CRUD; 403 sem `catalog:edit`; isolamento entre organizações (inclusive tentar associar categoria ou fornecedor de outra organização → erro); código de fornecedor duplicado → 409; histórico gerado.
6. **ADR (sem código):** escreva, com status **Proposto**, o ADR "Bibliotecas para planilhas, imagens e PDF", comparando as opções para:
   - leitura/escrita de `.xlsx` (ex.: exceljs);
   - leitura de CSV (ex.: csv-parse);
   - processamento de imagem (ex.: sharp: rotação EXIF, remoção de metadados, miniatura WebP);
   - geração de PDF (ex.: pdfmake, pdfkit ou HTML → PDF com Chromium).
   Critérios: licença, manutenção, tamanho na imagem Docker, binários nativos no `node:22-slim` e no Windows de desenvolvimento, desempenho com 200 fotos, fontes com acentuação. **Pare após o ADR e peça aprovação**, porque B13–B16 dependem dele.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
