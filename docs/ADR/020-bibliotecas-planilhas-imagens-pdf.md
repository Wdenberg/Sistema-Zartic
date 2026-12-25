# ADR-020 — Usar read-excel-file, write-excel-file, csv-parse, sharp e pdfmake para planilhas, imagens e PDF

| Campo | Valor |
|---|---|
| **Status** | Proposto |
| **Data** | 2026-12-25 |
| **Decisores** | Proprietário Zartic |
| **Relacionados** | [ADR-011](011-implantacao-servidor-empresa.md) · [ADR-015](015-armazenamento-disco-local.md) · `docs/spec/catalogo-projetos.md` (RN-110, RN-140 a RN-143, RN-160 a RN-164) · tarefas B13, B15 e B16 |

## 1. Contexto
A feature "Catálogo e Projetos" precisa de quatro coisas que a API ainda não faz:

- **ler planilhas** de preço: `.xlsx` (primeira planilha) e `.csv` (UTF-8 ou Windows-1252), até 5 MB e 5.000 linhas (B13);
- **escrever `.xlsx`**: o modelo de importação (B13) e o Excel interno do projeto (B16);
- **tratar fotos**: girar pelo EXIF, remover os metadados (inclusive GPS) e gerar miniatura WebP. São até 200 por projeto, uma por requisição (B15);
- **gerar PDF**: proposta com tabela agrupada por categoria e até 24 fotos (B16).

Restrições:

- a API roda em `node:22-slim` (Debian 12, glibc 2.36), num servidor da empresa, e o desenvolvimento também acontece no Windows;
- a CI reprova a dependência de produção com vulnerabilidade moderada ou acima (`pnpm audit --prod --audit-level moderate`);
- planilhas e fotos vêm de fora: são entrada não confiável.

Nada foi instalado para escrever este ADR. Os dados saíram, em 2026-12-25, do registro do npm, da base de avisos do GitHub, da leitura dos pacotes publicados e de um contêiner descartável `node:22-slim`. **O desempenho não foi medido**: a §5 diz o que cada tarefa precisa medir.

## 2. Decisão
**Usamos `read-excel-file` e `write-excel-file` para `.xlsx`, `csv-parse` para `.csv`, `sharp` para imagens e `pdfmake` para PDF.**

| Uso | Biblioteca | Versão avaliada | Licença | Tarefa |
|---|---|---|---|---|
| Ler `.xlsx` | `read-excel-file` | 9.3.32 (2026-12-22) | MIT | B13 |
| Escrever `.xlsx` | `write-excel-file` | 4.1.23 (2026-12-22) | MIT | B13, B16 |
| Ler `.csv` | `csv-parse` | 7.0.3 (2026-09-25) | MIT | B13 |
| Imagens | `sharp` | 0.35.6 (2026-11-28) | Apache-2.0; a `libvips` que vem junto é LGPL-3.0 | B15, B16 |
| PDF | `pdfmake` | 0.3.16 (2026-12-04) | MIT | B16 |

Regras de uso:

- Cada biblioteca fica atrás de uma porta em `infra/` (planilha, imagem e PDF). O service não a importa, e trocar uma delas não mexe em regra de negócio.
- Cada uma entra na tarefa que a usa, não antes.
- **`.xlsx` recebido:** `read-excel-file` descompacta tudo na memória. Antes de chamá-la, o B13 confere o tamanho descompactado e o número de entradas do ZIP e recusa o que passar do teto, para que um arquivo pequeno não esgote a memória. Preço lido como número vira centavos por arredondamento explícito, nunca por conta em `float`.
- **`.csv`:** a codificação é resolvida com o `TextDecoder` do Node (UTF-8 estrito e, se falhar, `windows-1252`), sem `iconv-lite`. As colunas são tratadas por posição, sem a opção `columns`, que já teve falha de segurança (GHSA-8cw4-87c7-c6xx, corrigida na 7.0.2).
- **`.xlsx` gerado:** texto vai como texto, nunca como fórmula.
- **Fotos:** `autoOrient()` e regravação. O sharp remove os metadados por padrão, então nenhum `keep*`/`with*Metadata` é usado. `limitInputPixels` tem teto explícito, e só JPEG, PNG e WebP chegam a ele (RN-140).
- **PDF:** pdfmake e pdfkit só aceitam JPEG e PNG. As fotos da proposta são reduzidas para JPEG pelo sharp na hora da exportação, o que também limita o tamanho do arquivo.
- **PDF sem acesso externo:** `setUrlAccessPolicy` e `setLocalAccessPolicy` negam tudo, menos as fontes do próprio pacote (o pdfmake já teve falha de SSRF, corrigida na 0.3.6).
- **Fonte:** Roboto em TTF, que vem no pacote do pdfmake e é embutida no PDF. Um teste do B16 confere os acentos e o "R$".

## 3. Alternativas consideradas
Tamanho = soma dos pacotes descompactados, com as dependências.

### Planilha `.xlsx`
| Alternativa | Prós | Contras | Resultado |
|---|---|---|---|
| **`read-excel-file` + `write-excel-file`** | MIT, versões deste mês, sem aviso de segurança, sem binário nativo, 15 MiB as duas; negrito, cor, formato de moeda, mesclagem e linhas congeladas | Duas bibliotecas; menos recursos; lê o arquivo inteiro na memória | **Escolhida** |
| `exceljs` 4.4.0 | Lê e escreve; a mais completa e muito usada (30 milhões de downloads por semana) | Última versão em 2023-10; 32 MiB e quase 200 pacotes; **reprova o nosso `audit`**: `unzipper` (alta) e `uuid` (moderada), e o único "conserto" oferecido é voltar à 1.7.0 | Rejeitada |
| `xlsx` (SheetJS) 0.18.5 | Muito compatível | No npm parou em 2022, com duas falhas altas sem correção ali; as versões novas só saem pelo site do autor, fora do npm | Rejeitada |

No `exceljs`, a leitura comum usa `jszip`, e o `unzipper` só aparece na leitura por stream. O risco real poderia ser pequeno, mas exigiria uma exceção permanente na CI para um pacote parado.

### CSV
| Alternativa | Prós | Contras | Resultado |
|---|---|---|---|
| **`csv-parse`** | MIT, mantida, sem dependências, 1,5 MiB; aspas, quebra de linha no campo, BOM e limite por registro | Mais uma dependência | **Escolhida** |
| `papaparse` 5.7.2 | MIT, mantida, detecta o separador sozinha | Pensada para o navegador. Detectar entre `;` e `,` na linha de cabeçalho é simples | Viável, sem vantagem aqui |
| Escrever o nosso | Sem dependência | Os casos de aspas e quebra de linha são onde se erra, e a entrada vem de fornecedores | Rejeitada |

### Imagens
| Alternativa | Prós | Contras | Resultado |
|---|---|---|---|
| **`sharp`** | Referência no Node; binário pronto para Linux glibc ≥ 2.28 e Windows x64, sem compilar; cerca de 20 MiB no Linux; remove metadados por padrão | Código nativo lendo entrada não confiável; falhas altas herdadas da `libvips` e afins (três avisos corrigidos entre a 0.35.0 e a 0.35.5) | **Escolhida** |
| ImageMagick no contêiner | Maduro | Pacote do sistema na imagem e no Windows de cada pessoa; chamada de processo externo | Rejeitada |
| Biblioteca só em JavaScript (ex.: `jimp`) | Sem binário nativo | Decodifica no processo do Node e bloqueia as outras requisições; não avaliada a fundo | Rejeitada |

### PDF
| Alternativa | Prós | Contras | Resultado |
|---|---|---|---|
| **`pdfmake`** | MIT, mantida, sem binário nativo, 22 MiB com fontes; tabela com cabeçalho repetido, quebra de página e rodapé prontos | Layout declarativo, menos livre que HTML; fotos só em JPEG/PNG | **Escolhida** |
| `pdfkit` 0.21.0 | É a base do pdfmake; 11 MiB; controle total | Tabela que atravessa páginas, com cabeçalho repetido e grupos, fica por nossa conta | Rejeitada |
| HTML → PDF com Chromium | Layout livre, em HTML e CSS | No `node:22-slim`, baixa 208 MB e ocupa **738 MB** a mais; memória por exportação; um navegador inteiro para manter atualizado | Rejeitada |

## 4. Consequências
**Positivas**
- Nenhum pacote do sistema entra no Dockerfile, e só o `sharp` tem binário nativo, já pronto para Linux e Windows.
- O acréscimo na imagem é da ordem de 60 MiB descompactados, contra 738 MB só do Chromium.

**Negativas / custos aceitos**
- São cinco dependências de produção novas.
- Mudar o visual da proposta exige mexer em código, não em HTML.
- `sharp` traz a `libvips` sob LGPL-3.0. Ela é usada como biblioteca separada, sem alteração, num sistema interno. Se o sistema for distribuído a terceiros, a obrigação da licença precisa ser revista.

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| Nova falha na `libvips` | Alta | Alto | `audit` na CI, atualização rápida do `sharp`, só três formatos aceitos, limite de pixels |
| Planilha pequena que descompacta enorme | Baixa | Alto | Teto do tamanho descompactado antes da leitura (§2) |
| Planilha real de fornecedor que `read-excel-file` não lê bem | Média | Médio | Testar no B13 com arquivos sintéticos nos formatos dos fornecedores; `.csv` como saída; a porta permite trocar |
| Exportação lenta ou com muita memória | Média | Médio | Fotos reduzidas antes do PDF, até 24, e medição no B16 |

## 5. Implementação e verificação
- **B13:** portas de leitura e escrita de planilha e `csv-parse`. Medir 5.000 linhas. Testar ZIP que descompacta além do teto.
- **B15:** porta de imagem. Medir tempo e memória de uma foto de 10 MB e de uma fila de 200 fotos com 3 envios simultâneos (como o front fará). Testar que EXIF e GPS somem e que a rotação é aplicada.
- **B16:** porta de PDF. Medir a proposta com 24 fotos. Testar acentos no texto extraído do PDF.
- Em cada uma: `pnpm audit` limpo e build da imagem Docker, com o tamanho anotado no PR.
- **Rever se:** alguma das bibliotecas ficar um ano sem versão ou com falha sem correção; HEIC passar a ser aceito (P2 da especificação); a proposta precisar de um layout que o pdfmake não faça.

## 6. Referências
- [sharp: instalação](https://sharp.pixelplumbing.com/install/) e [segurança](https://sharp.pixelplumbing.com/security/)
- [pdfmake: changelog](https://unpkg.com/pdfmake@0.3.14/CHANGELOG.md)
- Avisos: [unzipper GHSA-2756-j7rr-9464](https://github.com/advisories/GHSA-2756-j7rr-9464) · [xlsx GHSA-5pgg-2g8v-p4x9](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9) · [xlsx GHSA-4r6h-8v6p-xvw6](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6) · [pdfmake GHSA-wp52-r2fp-4vmr](https://github.com/advisories/GHSA-wp52-r2fp-4vmr) · [csv-parse GHSA-8cw4-87c7-c6xx](https://github.com/advisories/GHSA-8cw4-87c7-c6xx) · [sharp GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w)
