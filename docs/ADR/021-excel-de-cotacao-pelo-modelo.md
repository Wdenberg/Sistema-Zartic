# ADR-021 — Preencher o modelo de cotação da empresa e gravar o Excel com senha, com código próprio

| Campo | Valor |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-29 |
| **Decisores** | Mantenedor |
| **Relacionados** | ADR-020 §2 (planilhas), ADR-015 (arquivos no servidor), `docs/spec/catalogo-projetos.md` RN-162, RN-163, RN-167 e RN-168 |

## 1. Contexto

- O mantenedor pediu que o Excel do projeto siga o modelo de cotação da empresa, inclusive no nome do arquivo, e abra com senha.
- O modelo tem 20 abas, cerca de 2 MB de XML, fórmulas entre abas, imagens, comentários e páginas fixas. Traz preços, custos e margens: não pode ir para o repositório.
- O `write-excel-file` (ADR-020) só cria planilhas novas, sem senha.
- Um `.xlsx` com senha não é um zip: é um arquivo composto da Microsoft ([MS-CFB]) com o zip cifrado dentro ([MS-OFFCRYPTO]).

## 2. Decisão

**A API preenche o modelo guardado no servidor, trocando só o conteúdo das células, e grava o resultado com a senha do modelo, com código próprio sobre o `crypto` e o `zlib` do Node.**

- **Modelo:** `deploy/templates/cotacao.xlsx`, montado somente leitura na API, fora do Git e da imagem, com a senha original. `QUOTE_TEMPLATE_PATH` aponta para ele, e `QUOTE_PASSWORD` o abre e fecha os exportados. Faltando um dos dois, só essa exportação responde 503.
- **Preenchimento** (`infra/spreadsheet/workbook-template.ts`): as posições ficam em `modules/projects/export/quote-sheet.ts`. Antes de preencher, a API confere os títulos do modelo; se algum mudou de lugar, recusa. Os resultados salvos das fórmulas saem, e o programa que abre o arquivo recalcula.
- **Senha** (`encrypted-xlsx.ts` e `compound-file.ts`): a mesma cifra do Excel atual, AES-256-CBC com SHA-512 e 100.000 voltas, com chave e sais novos por arquivo. As voltas cedem a vez, para não parar as outras requisições.
- A senha protege o arquivo fora do sistema. Não substitui permissão: exportar continua a pedir `projects:edit`.

## 3. Alternativas consideradas

| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **Código próprio sobre o Node** (escolhida) | Nenhuma dependência; o resto do modelo fica byte a byte; cerca de 350 linhas testadas | O formato é nosso para manter | — |
| `xlsx-populate` | Preenche e põe senha | Sem versão nova há anos; reescreve o arquivo inteiro | Pacote parado, como o `exceljs` no ADR-020 |
| `exceljs` | Muito usada | Não põe senha de abertura; reprova o nosso `audit` (ADR-020) | Não atende |
| LibreOffice no contêiner | Abre, calcula e grava com senha | Centenas de MB na imagem, um processo por exportação e risco de mudar o visual | Peso e fidelidade |
| Recriar o visual em código | Modelo no repositório, sem arquivo no servidor | 20 abas para refazer; cada ajuste do Comercial vira mudança de código | Custo |

## 4. Consequências

**Positivas**
- O arquivo é o que o Comercial já usa, com mão de obra, infraestrutura e resumo prontos para completar.
- Trocar o modelo, sem mudar as posições, não pede versão nova.

**Negativas / custos aceitos**
- A instalação ganha um passo manual, e o modelo fica fora do backup diário.
- Mudou a posição dos blocos no modelo, muda o código.
- Os totais só aparecem depois que o programa calcula: no modo protegido do Excel, depois de "Habilitar edição".
- Cada bloco tem um número fixo de linhas; acima dele, a exportação é recusada.

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| Arquivo com custo enviado ao cliente com as colunas só ocultas | Média | Alto | Senha, aviso no menu e PDF para o cliente |
| Senha única conhecida por muita gente | Média | Médio | Trocável no servidor; a senha não é a única barreira |
| Excel recusar o arquivo | Baixa | Alto | Mesma estrutura do arquivo do Excel, conferida; teste manual no Excel antes da release |

## 5. Implementação e verificação

- Testes com um modelo fictício (`apps/api/test/fixtures/quote-template.ts`): cifrar e abrir, senha errada, células, fórmulas compartilhadas, modelo trocado e modelo inválido.
- Com o modelo real, em 2026-12-29: a estrutura do arquivo saiu igual à do original, e o LibreOffice abriu com a senha, recusou sem ela e recalculou as 20 abas sem erro novo.
- **Rever se:** o modelo passar a mudar de posição com frequência, ou se for preciso mais de um modelo.

## 6. Referências

- [MS-OFFCRYPTO] e [MS-CFB], especificações abertas da Microsoft.
