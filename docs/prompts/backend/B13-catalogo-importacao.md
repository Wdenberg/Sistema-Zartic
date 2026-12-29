# B13 — Importação de planilha de preços por fornecedor

**Pré-requisitos:** B12 e ADR de bibliotecas aprovado
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` RF-107–109, RN-110–117, §5 (`supplier_import_mappings`, `catalog_imports`), §6.1

---

## Prompt

1. Migration de `supplier_import_mappings` e `catalog_imports`.
2. **Leitura do arquivo** (`catalog/import/`):
   - `.xlsx` (primeira planilha) e `.csv` com detecção de codificação (UTF-8/Windows-1252) e separador;
   - limites de 5 MB e 5.000 linhas (RN-110), com mensagens em PT-BR;
   - detecção do tipo por *magic bytes*, não pela extensão;
   - **proteção:** nunca avaliar fórmulas, ignorar macros e links externos, e limitar células e colunas lidas, para evitar arquivo malicioso ou "bomba de zip" no `.xlsx`. Antes da leitura, inspecionar o índice do zip e recusar acima de 50 MB descompactados, de 1.000 entradas ou de 100:1 de compressão em alguma entrada (ADR-020 §2), com teste de cada limite e de índice que declara tamanho menor que o real.
3. **Associação de colunas:** detectar os cabeçalhos; aceitar a associação enviada ou a salva para o fornecedor (RN-117); validar as obrigatórias (RN-111).
4. **Normalização de preço** (RN-112) em função pura, com testes de: `1.234,56`, `R$ 1.234,56`, `1234.56`, `1,234.56`, `12,5`, vazio, negativo e texto.
5. **Pré-visualização** (`POST /api/catalog/suppliers/{id}/imports`):
   - classificar cada linha conforme RN-113, reconhecendo o produto na ordem de RN-114;
   - sugerir até 5 produtos por nome parecido para as linhas sem correspondência;
   - listar as ofertas ausentes;
   - gravar em `catalog_imports` com `expires_at` = 1 h e a versão do catálogo do fornecedor (ex.: maior `revision`/`updated_at` das ofertas);
   - **não altera o catálogo.**
6. **Aplicação** (`POST /api/catalog/imports/{importId}/apply`):
   - transação única (RN-116);
   - 409 se a pré-visualização expirou ou o catálogo do fornecedor mudou;
   - aplica as decisões por linha (vincular, criar, ignorar) e a regra das ausentes (RN-115);
   - grava o histórico de preço com `source = import` (RN-106) e salva a associação (RN-117);
   - audita `catalog.import_applied` com contagens, sem o conteúdo da planilha;
   - linhas com erro nunca são gravadas.
7. `GET /api/catalog/imports/template`: modelo `.xlsx` com cabeçalhos e uma linha de exemplo fictícia.
8. Rate limit por usuário nas duas rotas de importação (ex.: 10/min).
9. **Testes:**
   - fixtures de planilhas sintéticas: Excel com cabeçalho em outra linha, CSV `;` em Windows-1252, preço em formato BR, 5.001 linhas (recusa), arquivo `.xlsx` renomeado de outro tipo;
   - reimportação idempotente;
   - concorrência (aplicar a mesma pré-visualização duas vezes → a segunda dá 409);
   - isolamento entre organizações.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
