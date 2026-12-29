# B16 — Exportação: PDF Gold/Premium e Excel interno

**Pré-requisitos:** B14, B15 e ADR de bibliotecas aprovado
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` RF-160–162, RN-160–165, §5 (`project_exports`), §6.4

---

## Prompt

1. Migration de `project_exports`.
2. `POST /api/projects/{id}/exports`:
   - `{ tier: 'gold'|'premium', format: 'pdf' }` ou `{ tier: 'internal', format: 'xlsx' }`;
   - usa sempre os dados gravados (RN-164); pacote sem item → 422;
   - registra e audita a exportação com a `revision` (RN-165);
   - responde o arquivo com `Content-Disposition` seguro (nome derivado do número do documento, RN-163).
3. **PDF** (RN-160, 161, 142):
   - cabeçalho com os dados do cliente e **GOLD** ou **PREMIUM** em destaque; número `2026-001-G`/`-P`; data;
   - tabela agrupada pela categoria principal, com descrição, quantidade, valor unitário e total; total geral do pacote;
   - **nenhuma menção ao fornecedor nem ao preço de catálogo**;
   - fotos marcadas ao final, até o limite da premissa P1, cada uma como JPEG de qualidade média gerado pelo sharp na exportação (o pdfmake não aceita WebP; a miniatura WebP é só para a tela, ADR-020 §2);
   - fontes com acentuação embutidas; valores em `pt-BR`.
   - Prepare o layout como template isolado (`export/pdf/proposal-template.ts`), para receber logo e textos da empresa depois.
4. **Excel interno** (RN-162): aviso "Documento interno, não enviar ao cliente" no cabeçalho, colunas do RN-162, subtotais, número `<projeto>-INT`. Proteção contra injeção de fórmula em textos (prefixar `=`, `+`, `-`, `@`).
5. Geração com limite de tempo e de memória; exportação com 24 fotos deve ficar abaixo de 10 s nesta máquina (meça e reporte).
6. `GET /api/projects/{id}/exports` com o histórico.
7. **Testes:**
   - extrair o texto do PDF gerado e verificar: o nome do fornecedor **não aparece**; só itens do pacote; total correto;
   - Excel: abrir o arquivo gerado e conferir colunas, totais e a proteção de fórmula;
   - pacote vazio → 422;
   - exportação registrada com a revision.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
