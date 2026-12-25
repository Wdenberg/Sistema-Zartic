# Revisão independente: Catálogo e Projetos (B13 a B16, F09 a F11)

**Commit revisado:** `9cd87a9` (merge do PR #77). Diff `git diff b87d928..9cd87a9`, lido no estado atual dos arquivos, em `aeb8c93` (branch `fix/catalog-projects-review`), que já inclui a F12.

| PR | Merge | Tarefa |
|---|---|---|
| #71 | `a88a88b` | B14, projetos (API) |
| #72 | `9d31d23` | B13, importação (API) |
| #73 | `06ff72e` | B15, fotos (API) |
| #74 | `23723bf` | B16, exportação (API) |
| #75 | `2f04034` | F09, telas do catálogo |
| #76 | `f014ef7` | F10, tela de importação |
| #77 | `9cd87a9` | F11, telas de projetos |

**Área sensível:** a revisão foi pedida pelo coordenador, depois do merge na `Developer` e antes da `main`. O foco foi arquivo enviado, isolamento, autorização e preço.

**Sessão:** separada da que escreveu o código.

## Resultado

- **Nenhum achado de gravidade alta.** Não achei falha de isolamento, custo ou fornecedor no PDF, nem erro de cálculo de preço.
- **Um achado médio:** a importação sugere vínculos que a API sempre recusa, e a recusa derruba a confirmação inteira.
- **Cinco achados baixos:** emoji cortado ao meio recusa a planilha toda; "Desativar todas" sobrevive à troca de colunas; a saída sem aviso depois de "Voltar"; preço que muda ao salvar sem a tela dizer; CSV lido na thread principal.
- Cinco notas, sem ação obrigatória.

## Achados

### 1. A importação sugere produtos que não podem ser vinculados (média)

**Onde:** `apps/api/src/modules/catalog/import/catalog-import.service.ts:78` (`addSuggestions`) e `:222` (a recusa); `catalog-import.rules.ts:345` (`createSuggester`); `apps/web/src/modules/catalog/import/ReviewStep.tsx:94` (o seletor).

O sugeridor considera todos os produtos ativos, inclusive os que já têm oferta do fornecedor da planilha. A aplicação recusa esses vínculos.

**Cenário reproduzido (PostgreSQL 16):** "Câmera Dome VIP 1230" tem a oferta `OLD-1` do fornecedor. A planilha nova traz `NEW-1`, "Câmera Dome VIP 1230 G2".
1. A linha sai como "sem correspondência", e a única sugestão é essa câmera.
2. A pessoa aceita a sugestão, decide as outras linhas e confirma.
3. A API responde 400: "O produto da linha 2 já tem oferta deste fornecedor."

O caso é típico: quando o fornecedor troca o código de um produto, o mais parecido é o que tem o código antigo.

**Efeito:** nada é gravado, porque a aplicação é tudo ou nada. A pessoa só descobre no último passo, uma linha por tentativa. A busca manual (`ProductPickerDialog.tsx:39-41`) já bloqueia esses produtos; o seletor de sugestões, não.

Pelo mesmo caminho, **duas linhas vinculadas ao mesmo produto** também só falham no fim (reproduzido: 400 na segunda linha).

**Sugestão:**
1. Tirar das sugestões os produtos que já têm oferta do fornecedor, ativa ou não. Não muda contrato.
2. Na tela, marcar o vínculo repetido na própria linha e bloquear o "Continuar".
3. *Depende do mantenedor:* em vez de esconder, mostrar "já tem oferta com o código OLD-1", como o erro de `catalog-import.rules.ts:308`, ou permitir trocar o código. A troca é regra nova.

### 2. Texto cortado no meio de um emoji recusa a planilha inteira (baixa)

**Onde:** `apps/api/src/modules/catalog/import/catalog-import.rules.ts:251-256`. O mesmo tipo de corte está na linha 109 (título de coluna) e em `apps/api/src/infra/spreadsheet/spreadsheet.ts:103`; esses dois não foram testados.

`slice(0, 80)` e `slice(0, 250)` contam unidades UTF-16. Se o limite cai no meio de um emoji, sobra meio caractere, que o PostgreSQL não aceita em `jsonb`.

**Cenário reproduzido (PostgreSQL 16):**

| Planilha | Resposta |
|---|---|
| Uma linha boa e outra com nome de 249 letras, um emoji e mais texto | 400 "Dados inválidos para gravação." |
| Uma linha boa e outra com categoria de 79 letras, um emoji e mais texto | 400 "Dados inválidos para gravação." |

**Efeito:** a primeira deveria ser só uma linha com erro ("Nome com mais de 250 caracteres"), e a segunda, só um aviso. A planilha toda é recusada, sem dizer qual linha. É raro.

**Sugestão:** uma função única de corte, com `slice(0, n).toWellFormed()` ou descartando o meio caractere do fim, usada nos três lugares. Teste com o emoji na fronteira.

### 3. "Desativar todas" continua marcado quando a lista de ausentes muda (baixa)

**Onde:** `apps/web/src/modules/catalog/import/ImportPage.tsx:111` (`associate`) e `:114` (`redo`).

Trocar as colunas zera as decisões, com o comentário "as escolhas anteriores não valem", mas não zera `missingOffers`.

**Cenário reproduzido (teste de componente):** a conferência mostra 1 oferta ausente, e a pessoa marca "Desativar todas". Ela volta, troca a coluna do código e confere de novo. Agora são 40 ausentes, as escolhas das linhas foram zeradas e "Desativar todas" segue marcado.

Em `redo`, depois de um 409, o código tem o mesmo efeito (deduzido).

**Efeito:** ofertas desativadas sem uma escolha feita sobre aquela lista. O total aparece na confirmação e a desativação é reversível, por isso a gravidade é baixa.

**Sugestão:** `setMissingOffers('keep')` em `associate`. Em `redo`, voltar a "manter" quando a lista de ausentes for diferente.

### 4. "Voltar" para as colunas desliga o aviso de saída (baixa)

**Onde:** `apps/web/src/modules/catalog/import/ImportPage.tsx:83` (`const unsaved = step >= 2 && !apply.isSuccess`).

**Cenário reproduzido (teste de componente):** com todas as linhas decididas, a pessoa clica em "Voltar" (passo Colunas) e depois em "← Catálogo". A tela sai sem perguntar, e as escolhas se perdem.

**Efeito:** contraria a especificação §7, que pede a confirmação "depois da pré-visualização". Numa planilha grande, é bastante trabalho perdido. Continuar com as mesmas colunas preserva as escolhas, então elas ainda valem no passo Colunas.

**Sugestão:** proteger também quando houver escolha feita, por exemplo `(step >= 2 || Object.keys(decisions).length > 0) && !apply.isSuccess`.

### 5. O preço de um item novo pode mudar ao salvar, sem aviso (baixa)

**Onde:** `apps/web/src/modules/projects/draft.ts:181-192` (`toBody`) e `apps/web/src/modules/projects/components/ProjectEditor.tsx`, no `onSuccess` do salvar.

Para item novo sem preço editado, a tela não envia o preço. A API congela o do momento de salvar. O comentário mostra que é intencional, e a regra em si é defensável.

**Cenário:** a tela mostra R$ 10,00, outra pessoa reajusta a oferta para R$ 20,00, e a primeira salva. A API grava R$ 20,00 (reproduzido, corpo igual ao da tela). A tela diz só "Projeto salvo." (deduzido da leitura).

**Efeito:** o subtotal muda, e quem salvou pode exportar uma proposta com um valor que não conferiu.

**Sugestão:** comparar o rascunho enviado com a resposta e avisar: "O preço de N itens mudou no catálogo". Recusar com 409 seria mudança de contrato e *depende do mantenedor*.

### 6. CSV é lido na thread principal da API (baixa)

**Onde:** `apps/api/src/infra/spreadsheet/spreadsheet.ts:127` (`readCsv`).

O `.xlsx` vai para uma thread separada, mas o CSV não. **Medido:** um CSV de 5 MB só com vírgulas ocupou a thread por 1,3 s nesta máquina.

**Efeito:** durante esse tempo, a API não atende ninguém. Só quem tem `catalog:edit` envia, e há limite de 10 envios por minuto, então o risco é pequeno. Uma planilha normal não chega perto disso.

**Sugestão:** ler o CSV no mesmo worker, ou recusar cedo a linha com colunas demais.

## Notas (sem ação obrigatória)

1. **Fila do `.xlsx`:** uma leitura por vez, sem teto de espera. Um arquivo minúsculo, com número de linha absurdo, ocupa cerca de 1,9 s antes de ser recusado. Com oito deles na frente, uma planilha boa esperou 14,7 s. A proteção funciona; só a espera cresce.
2. **Símbolos sem desenho no PDF:** `→` e emoji saem como quadrado, porque a Roboto embutida não os tem. `≥ Ω ½ ² ″ Ø µ` saem certos.
3. **CSV com quebras misturadas** (primeira linha com CRLF e o resto só com LF) junta as linhas seguintes numa só. Raro.
4. **Foto órfã:** se o processo cair entre gravar o arquivo e a transação, o arquivo fica no disco sem registro (deduzido). Falhas comuns são limpas.
5. **Caractere nulo (`\u0000`) em texto dá 500** também em Projetos e nas buscas. Já registrado na revisão do B12 como tema de todos os módulos. No CSV, o arquivo é recusado com 415.

## O que foi conferido

**Arquivos enviados**
- Bomba de zip, tamanho declarado falso, excesso de entradas, entidades XML e DOCTYPE: recusados ou sem efeito. O tipo sai do conteúdo, não da extensão.
- Texto que parece fórmula é neutralizado no Excel interno, e caracteres de controle não quebram o XML.
- Fotos: EXIF, GPS e perfil de cor removidos, orientação aplicada, WebP animado vira o primeiro quadro. As chaves dos arquivos usam só ids do servidor.
- Limite de 200 fotos com 8 envios simultâneos e 198 gravadas: 2 aceitas, 6 recusadas, 4 arquivos novos (2 originais e 2 miniaturas), nenhum sobrando.
- Apagar o projeto durante dois envios: nenhum arquivo órfão nessa rodada.

**Isolamento e autorização**
- Toda rota declara o menor escopo suficiente. Toda consulta filtra por `organization_id`, inclusive nos joins.
- O tipo de dados do PDF não tem campo de fornecedor nem de preço de catálogo.

**Preços**
- Centavos inteiros do início ao fim. Totais em colunas geradas no banco, iguais aos da tela, do Excel e do PDF.
- O congelamento (RN-125) e o preço editado (RN-126) seguem a especificação.

**Concorrência (PostgreSQL 16)**
- 15 projetos criados ao mesmo tempo: 15 números diferentes.
- 5 gravações com a mesma `revision`: uma 200, quatro 409.
- A mesma pré-visualização aplicada duas vezes ao mesmo tempo: 200 e 409.

**Banco:** migrations 0013 a 0016 com FKs compostas, índices, checks e `ON DELETE SET NULL` por coluna. Auditoria na mesma transação.

**Front:** o 409 do projeto junta as duas versões item a item, o que é digitado durante a gravação continua pendente, e a lista de 5.000 linhas é virtualizada.

## Comandos rodados

| Comando | Resultado |
|---|---|
| API: `typecheck`, `lint`, `db:check` | ok |
| API: `test` | ok: 95 arquivos, 1163 passaram, 8 pulados |
| Front: `typecheck`, `lint` | ok |
| Front: `test` | ok: 61 arquivos, 609 testes |
| Front: `build` e `bundle:check` | ok |
| E2E no Chromium: `catalog`, `catalog-import`, `projects` | ok: 4, 3 e 5 testes |

**Medições nesta máquina:** PDF de 500 itens, 1,2 a 1,6 s; 24 fotos e o PDF, 4,8 s; sugestões para 5.000 linhas contra 20.000 produtos, 0,4 s, com bloqueio máximo de 19 ms.

**Sondas:** scripts fora do repositório e um teste temporário do front, já apagado. O PostgreSQL 16 foi um contêiner próprio, já removido. Só dados fictícios, e nenhum arquivo versionado foi alterado.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck`, `lint` e `test` verdes
- [x] Sem `console.log`, `TODO` ou `any` injustificado nos módulos revisados

**Segurança**
- [x] `config.access` com o menor escopo em toda rota nova
- [x] Toda consulta filtra por `organization_id`
- [x] Nenhum segredo em resposta, log, auditoria ou URL no código lido
- [x] Entradas validadas por Zod, com limites de tamanho (ressalva: achado 2)

**Banco**
- [x] Migrations geradas e coerentes com o schema (`db:check`); só acrescentam, sem alterar nem apagar dados
- [x] Nomes de constraints e índices no padrão, FKs indexadas
- [x] Escritas em transação, com a auditoria junto

**Contratos e documentação**
- [x] Schemas de resposta declarados, com escopos e erros
- [ ] Especificação e código iguais: diferença no §7 (achado 4)
- [x] Fragmentos do changelog presentes para as sete branches
- N/A ADR novo: a decisão está no ADR-020

**Operação**
- [x] Ações sensíveis auditadas
- N/A métrica de integração nova: nenhum serviço externo novo
- N/A cache: nada novo no cache da API

## Fora da revisão

**Com menos profundidade**
- **F09 (#75):** li o código e rodei os testes e o E2E, sem sondas próprias. Foi o PR menos atacado.
- **F11 (#77):** a junção depois do 409 foi conferida por leitura e pelos testes existentes, sem combinações novas.
- **B16 (#74):** o visual do PDF foi olhado só em algumas páginas.

**Não feito**
- `SPEC.md` e ADR-013 não foram relidos nesta revisão; o front foi comparado com a especificação do módulo e com os prompts.
- CSS, leitor de tela e contraste: só o que os testes cobrem.
- O driver de disco real e a formatação das ações novas na tela de auditoria não foram conferidos.
- Build da imagem Docker, deploy, rollback e restauração de backup não foram executados.
- E2E em outros navegadores não foi rodado.
- B12 e F12 já tinham revisão própria e serviram só de contexto.

## Resposta do autor (2026-12-25)

Os seis achados foram corrigidos na branch `fix/catalog-projects-review`, cada um com teste:

| Achado | Correção |
|---|---|
| 1 | `addSuggestions` deixa de fora os produtos com oferta do fornecedor, ativa ou não. A tela marca o vínculo repetido na linha e bloqueia o "Continuar" (`repeatedLinks`). O teste de integração que esperava a sugestão recusável foi corrigido |
| 2 | Corte único em `shared/text.ts`, que descarta o meio caractere, nos campos da linha e nos títulos de coluna. O texto da leitura da planilha é limpo antes de ser usado |
| 3 | Trocar as colunas volta a "Manter". Refazer depois do 409 também, com aviso, se a lista de ausentes mudou |
| 4 | A guarda de saída vale enquanto houver escolha feita |
| 5 | A mensagem do salvar diz quais preços mudaram, e de quanto para quanto |
| 6 | O CSV é lido numa thread à parte, com os mesmos limites e a mesma fila do `.xlsx` |

As opções que dependiam do mantenedor (trocar o código da oferta pela importação e recusar o salvar com 409) ficaram de fora: nenhuma é necessária para a correção.

**Notas:** ficam como estão. A fila de leitura sem teto de espera agora inclui o CSV: continua limitada pelos 10 envios por minuto por usuário e pelos 20 s por leitura.

Nenhuma correção toca área sensível (`DEVELOPER.md` §7.3, item 4).
