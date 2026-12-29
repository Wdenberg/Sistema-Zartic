# Revisão independente: terceira correção da branch `chore/auvo-ticket-fields` (decisão D3, comando `auvo:ticket-fields`)

**Commit revisado:** `689ea6f` ("fix(api): never collapse the ticket or fixed objects in auvo:ticket-fields"), o único depois de `77b8f82`. Diff `git diff 77b8f82..689ea6f`: 7 arquivos, +333 −102, em `apps/api/src/modules/integrations/auvo/auvo.fields.ts` e no teste dele, em `apps/api/src/cli/_shared.ts` e no teste dele, em `docs/spec/auvo-atendimentos.md`, no `DEVELOPER.md` e no fragmento `docs/changelog/unreleased/chore-auvo-ticket-fields.md`.

**O que ele corrige:** o achado médio e os cinco baixos do [relatório anterior](2026-12-15-chore-auvo-ticket-fields-correcao-2.md), mais as notas 2 (`defaultValue`) e 3 (limite de linhas antes da fusão). Revisão curta, só deste commit, feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:**
- **O achado médio anterior está corrigido.** O chamado nunca vira mapa, e a tarefa do Auvo com 45 campos aparece campo a campo (X3, X3b). Há teste para os dois.
- **Os cinco baixos anteriores estão corrigidos**, com experimento e teste. As notas 2 e 3 também (X11, X16b), e a SH4 agora derruba teste.
- **Achados novos: nenhum alto, nenhum médio e cinco baixos.**
  1. O critério de mapa pelo **maior** objeto: um objeto grande basta para um mapa de logins que varia deixar de ser mapa, e os nomes aparecem na coluna Campo (Y1b). É regressão em relação a `e9a61ad`. O caso das mesmas chaves em todos os chamados (Y1a, X13) é o resíduo documentado.
  2. O `kindLabel` vale também para `value`/`valor`/`title`/`titulo`. Num objeto ou lista com nome de tipo (`addressType`, `contactTypes[]`), um nome ou endereço repetido aparece (Y2).
  3. Falso oculto: com duas chaves de rótulo, o campo à parte usa só a primeira. Se ela for um código interno, o rótulo "Prioridade" da outra não aparece em lugar nenhum (Y4).
  4. Falso oculto: o corte de 400 linhas segue a ordem de aparição. Um campo que só existe em chamados posteriores, como o `closeDate` dos encerrados, cai primeiro (Y5).
  5. Documentação: o `DEVELOPER.md` promete `<chave>` para nomes e logins, e o aviso da saída pede para conferir só os valores.
- **Duas passadas:** nenhuma divergência que vaze. A única diferença entre elas é para o lado seguro (Y3).
- **Prioridade, situação, primeiro atendimento e encerramento** continuam legíveis no formato provável (X3, X3b, X11). Os falsos ocultos novos (achados 3 e 4) dependem de formatos menos prováveis.

## Comandos rodados

Os comandos rodaram em `689ea6f`, com as quatro alterações locais do mantenedor presentes (só em `apps/web`, fora do que esta branch toca). Os experimentos rodaram por scripts numa pasta temporária da sessão, fora do repositório, com `pnpm exec tsx` a partir de `apps/api`. Eles importam `describeFields` e `formatFieldReport` pelo caminho absoluto:
- `exp4.ts` (X1 a X14) e `exp5.ts` (X16) são os do relatório anterior, sem mudança;
- `exp6.ts` (Y1 a Y5 e X16b) é novo. Ele compara o código novo com uma cópia de `auvo.fields.ts` em `77b8f82`, tirada por `git show` para a pasta temporária.

Nenhum comando chamou o Auvo real nem o CLI.

| Comando | Resultado |
|---|---|
| `rtk bypass pnpm exec tsc --noEmit -p .` (em `apps/api`) | ok, saída 0 |
| `rtk bypass pnpm exec eslint src test` (em `apps/api`) | ok, saída 0, sem mensagens |
| `rtk bypass pnpm exec vitest run src/modules/integrations/auvo src/cli` | ok: 10 arquivos, 180 testes (eram 165) |
| `pnpm exec tsx exp4.ts`, `exp5.ts` e `exp6.ts` | ver "Experimentos" |
| `node mutate.mjs` (9 mutações e 5 controles) e `node mutate-detail.mjs K7` | ver "Mutações e controles" |
| `sha256sum -c` de `auvo.fields.ts`, `auvo.fields.test.ts`, `_shared.ts` e `_shared.test.ts`, antes e depois | iguais |
| `git status --short` no fim | só as quatro alterações locais do mantenedor e este relatório |

## Achados anteriores

### 1. Média: o colapso de mapas valia para o chamado e para objetos fixos — **corrigido**

- **O que mudou:**
  - só objetos internos têm as chaves contadas (`auvo.fields.ts:256`);
  - um objeto é mapa só com mais de 100 chaves, ou com mais de 30 e mais do dobro do maior objeto (`:366`).
- **Experimentos:**
  - **X3:** a tabela normal, com `status` "Aberto" ×3 · "Finalizado" ×3, `interactions[].userType` "Atendente" ×6, `firstResponseDate` e `closeDate` "só datas" e `customFields[].value «Prioridade»` "Alta" ×3 · "Baixa" ×3. `extraField` aparece com `1/6`. Nenhum `<chave>` e nenhum rótulo raro.
  - **X3b:** 45 linhas `tasks[].*`, uma por campo da tarefa, entre elas `taskStatus` "3" ×3 · "5" ×3, `checkInDate`/`checkOutDate` "só datas", `finished` `true ×3 · false ×3` e `taskTypeDescription` "Preventiva" ×6. `userToName` e `customerDescription` ficam "não mostrados".
- **Testes:** `auvo.fields.test.ts:423` (o critério), `:436` (chamado) e `:445` (tarefa). P18 derruba o `:423`, e P19 o `:436`.
- **Efeito colateral:** um mapa com as mesmas chaves em todos os itens deixou de ser mapa (X13, X16, Y1a), e um objeto grande basta para desligar a detecção (Y1b). Ver o achado novo 1.

### 2. Baixa: o rótulo personalizado em menos de 3 chamados ainda aparecia — **corrigido**

- **Duas passadas** (`:349-351`, `:285-290`): o campo à parte, e com ele os campos de dentro, só nasce para os rótulos contados em 3 chamados. Além disso, `.`, `[`, `]`, `«` e `»` do rótulo viram espaço (`:281`).
- **Experimentos:**
  - **X4:** só `customFields[].value «Prioridade»` "Alta" ×5. Os internos das respostas raras ficam sem rótulo, `customFields[].value.id`/`.name` e `customFields[].value[]`, "não mostrados";
  - **X5:** a lista vira `customFields[].<chave>` "não mostrados";
  - **X3:** nenhum rótulo raro;
  - **X14:** o rótulo repetido no mesmo chamado não conta como 3.
- **Testes:** `:302` e `:365`. P21 os derruba.

### 3. Baixa: a "primeira chave de rótulo" nem sempre era o rótulo — **corrigido**

- **O que mudou:** nome exato ou com `custom`/`field` antes (`:67-68`). A chave nunca é `<chave>` (`:180`). Com duas chaves de rótulo, nenhuma mostra valores (`:253`).
- **Experimentos:**
  - **X6:** `customFields[].<chave>` "não mostrados";
  - **X7:** tudo "não mostrados";
  - **X8:** `fileName` e `fullName` "não mostrados", `description` "Contrato" ×6 · "Tipo de cadastro" ×6, e `customFields[].value «Tipo de cadastro»` "Completo" ×6;
  - **X9:** as cinco listas "não mostrados", pelas palavras novas `recipient`, `approver` e `destinatario`.
- **Testes:** `:302` (duas chaves de rótulo) e `:343` (nome exato, nunca `<chave>`). P20 derruba o `:302`; não mutei `CUSTOM_LABEL` nem a checagem de `<chave>`.
- **Efeito colateral, sem achado:** o X6b (`{ "Nome do campo": "Prioridade", valor }`) perdeu o campo à parte, que antes mostrava "Alta" ×6. Uma chave com espaço num item de API é improvável.
- **Falso oculto novo**, do mesmo trecho: ver o achado novo 3.

### 4. Baixa: a exceção de tipo casava por trecho do nome — **corrigido**

- **O que mudou:** `isKindName` (`:153-157`) exige o termo como última palavra, ou como penúltima antes de um sufixo de rótulo. A exceção vale também no pai direto de um rótulo genérico (`:171`).
- **X1:**
  - **ficam ocultos:** `userPrototype`, `clienteLogotipo`, `userTypeStatus`, `userType2.name`, `userTypeObj.name` e `user.type`;
  - **passa a aparecer:** `authorType.description` "Atendente" ×6;
  - **risco aceito:** `customerTypeDescription` "Síndica Joana Lima" ×3 e `responsibleType` "Carlos Souza (técnico)" ×3. É o texto repetido, e o aviso da saída agora cita o tipo de pessoa (`:424`).
- **Testes:** `:203`. P4, P8 e P17 o derrubam.
- **Mas** o pai direto liberado inclui `value` e `title`: ver o achado novo 2.

### 5. Baixa: documentação — **corrigido**

- **Especificação** (`docs/spec/auvo-atendimentos.md`):
  - **3 chamados** (`:84`): a regra vale agora, pelas duas passadas;
  - **mapa** (`:86`): descrito como objeto interno cujas chaves variam;
  - **rebaixamento permanente** (`:83`): registrado.
- **`DEVELOPER.md:199`:** cita a contagem de `true`/`false` e a troca de chaves por `<chave>`.
- **Fragmento:** já não se contradiz.
- **Resta:** o `DEVELOPER.md` agora promete demais (achado novo 5).

### 6. Baixa: mutações verdes — **corrigido** nas que conferi

SH4 e SH4b (saída 1 do `runCommand`, pelo `envSource`) derrubam os testes de `_shared.test.ts:54`. Também os derrubam:
- P4 (palavra de pessoa só no pai ou no avô);
- P8 (sem o plural em `-eis`);
- P17 a P21 (as regras novas).

O teste de tabela traz `statuses`, `situacoes`, `states`, `estados`, `importance` e `impacto` (era a M38). Não refiz as 64 mutações do autor.

### Notas anteriores

- **Nota 2 (`defaultValue`): resolvida.** No X11, o campo à parte é `customFields[].value «Prioridade»`, "Alta" ×3 · "Baixa" ×3, e `defaultValue` fica "não mostrados".
- **Nota 3 (limite de linhas antes da fusão): resolvida.**
  - X16b (13 mapas de chaves que variam): 26 linhas, nenhuma omitida. Antes eram 26 linhas, com "+29 campo(s) além do limite".
  - O X16 original (as mesmas 35 chaves nos 3 chamados) agora dá 400 linhas e 68 omitidas, porque esses objetos deixaram de ser mapa (achado novo 1).

## Achados novos

### 1. Baixa: um objeto grande basta para um mapa por login deixar de ser mapa (regressão)

- **Onde:**
  - `auvo.fields.ts:258`: `largest` guarda o **maior** objeto visto;
  - `:366`: o objeto é mapa com `keys.size > 2 * largest`.
- **Cenários:**
  - **Y1b, regressão:** `readBy` com 18 logins num chamado e 1 login diferente em cada um dos outros 17. São 35 chaves na amostra, e 35 não passa de 2 × 18. A tabela lista `readBy.joana`, `readBy.carlos`, `readBy.mariana`... 35 nomes na coluna Campo. Em `77b8f82`, a saída era só `readBy.<chave>`. As chaves variam de um item para outro, como diz a especificação (`:86`), mas um único chamado grande desliga a detecção.
  - **Y1a e X13, resíduo documentado:** as mesmas 32 chaves em todos os chamados não são mapa. Os nomes aparecem como campo, e os de dentro mostram valores de opção (`answers.login0.status` "Lido" ×3). A especificação (`:86`) e o teste (`auvo.fields.test.ts:431`, `keysOf(16, 16)`) fixam isso de propósito; é o caso `answers.Maria` com mais chaves.
  - **Y1c e Y1d, iguais antes e depois:** com 18 chaves, os nomes aparecem nas duas versões (resíduo). Com 60 chamados de 2 chaves cada, de um grupo de 34, a saída é `<chave>` nas duas.
- **Por que baixa:**
  - exige um dicionário indexado por login ou primeiro nome no JSON do chamado (o mais comum numa API é uma lista), com chaves de uma palavra, sem `@`, ponto ou espaço;
  - os valores continuam ocultos;
  - a correção é barata, e vale antes de rodar em produção.
- **Correção sugerida:**
  - **trocar o maior objeto pela média de chaves por objeto.** `parents.get(prefix)` já conta os objetos. O controle K4 faz isso: os 180 testes ficam verdes, o Y1b volta a `readBy.<chave>` e o X3 e o X3b continuam com a tabela normal;
  - **ressalva:** com a média, um objeto de campos fixos que omite os nulos (cada item com poucos dos campos possíveis) pode virar mapa. Uma alternativa é o segundo maior objeto, que ignora um só fora da curva;
  - **para o Y1a:** registrar o resíduo onde o operador lê (achado 5);
  - **teste:** Y1b.

### 2. Baixa: o `kindLabel` libera também `value`, `valor`, `title` e `titulo`

- **Onde:** `auvo.fields.ts:171` usa `GENERIC_LABEL` (`:65`), que inclui `value|valor|title|titulo|rotulo`. Com o pai `<palavra>Type`/`Types`/`Tipo`, a palavra de pessoa ou de dado pessoal do pai deixa de bloquear.
- **Cenário** (Y2, 6 chamados):
  - **aparecem:**
    - `addressType.value` "Rua das Flores 12" ×6;
    - `contactTypes[].value` "Joana Lima" ×6;
    - `requesterType.title` "Síndica Joana Lima" ×6;
    - `responsibleType.name` "Carlos Souza" ×3;
  - **continuam ocultos**, pelas regras de valor: o e-mail em `contactTypes[].value` e o CPF em `documentType.value`;
  - **em `77b8f82`:** tudo isso ficava "não mostrados".
- **Além do risco aceito?**
  - `requesterType.title` e `responsibleType.name` são o texto repetido num campo de tipo: o risco aceito, agora avisado na saída;
  - `addressType.value` e `contactTypes[].value` não são texto digitado num campo de opção. São dados num par `{ type, value }` guardado sob um nome de tipo.
- **Por que baixa:** pede um contêiner com nome de tipo que guarde o dado em si, o que é raro. Números de 8 dígitos e e-mails continuam barrados.
- **Correção sugerida:**
  - restringir o `kindLabel` a `id|code|codigo|name|nome|description|descricao|desc|label|rotulo`. O controle K6 faz isso: os 180 testes ficam verdes, `addressType.value`, `contactTypes[].value`, `requesterType.title` e `authorType.value` ficam ocultos, e `authorType.description`/`.label`/`.id` continuam aparecendo;
  - **teste:** Y2.

### 3. Baixa: com duas chaves de rótulo, o rótulo de opção da segunda some

- **Onde:** `auvo.fields.ts:271` (o campo à parte usa `labelKeys[0]`) e `:253` (com duas chaves, nenhuma mostra valores).
- **Cenário** (Y4): `{ id, name: "campo_12", description: "Prioridade", value: "Alta" | "Baixa" }`. Em `name` fica um código interno, em `description` o rótulo:
  - **agora:** nada mostra "Prioridade". `name`, `description` e `value` ficam "não mostrados", e não há campo à parte;
  - **em `77b8f82`:** aparecia "campo_12" ×6, que também não respondia à D3;
  - **o formato `{ customFieldName: "Prioridade", customFieldDescription, customFieldValue }`** (Y4b) funciona, porque o rótulo vem primeiro.
- **Por que baixa:** depende de um item com código interno antes do rótulo. O formato do AuvoDesk não é conhecido.
- **Correção sugerida:**
  - criar o campo à parte pela primeira chave de rótulo cujo texto tenha termo de opção, e não pela primeira de todas. O rótulo continua passando pelas regras duras: termo de opção, até 40 caracteres, sem palavra de pessoa nem cara de dado pessoal, e em 3 chamados;
  - o controle K7 faz isso e mostra `customFields[].value «Prioridade»` "Alta" ×3 · "Baixa" ×3 no Y4;
  - **efeito no teste:** K7 derruba um teste (`auvo.fields.test.ts:343`), na asserção da lista de caminhos com `«`, que tem 3 itens em vez de 2. No item `{ value: "Alta", description: "Joana Fictícia", name: "Prioridade" }` desse teste, o campo à parte passaria a nascer de `name`. O teste precisaria ser ajustado;
  - **teste:** Y4.

### 4. Baixa: o corte de 400 linhas tira primeiro os campos que só aparecem em chamados posteriores

- **Onde:** `auvo.fields.ts:387-389`: o corte segue a ordem de inserção. Essa ordem é a do percurso em profundidade do 1º chamado, depois os campos novos do 2º, e assim por diante.
- **Cenário** (Y5, construído):
  - 6 chamados, com uma tarefa de 45 campos, cada um com um objeto de 8 chaves, e `closeDate` só nos 2 chamados encerrados (a API omite o nulo);
  - **agora:** `closeDate` some da tabela, e a saída só diz "+10 campo(s) além do limite de 400 linhas";
  - **em `77b8f82`:** a tarefa virava mapa, a tabela era curta e `closeDate` aparecia, 2/6, "só datas".
- **Por que baixa:**
  - só vale acima de 400 campos;
  - no X3 com o X3b, a tabela tem cerca de 90 linhas;
  - mas, sem o colapso dos objetos fixos, o limite ficou mais perto. E o operador não sabe quais campos caíram.
- **Correção sugerida:**
  - cortar pelos campos mais rasos primeiro (ordenar por número de trechos antes do `slice`). O controle K5 faz isso: os 180 testes ficam verdes, e o Y5 volta a mostrar `closeDate`;
  - ou listar, na linha do corte, os prefixos que perderam campos;
  - **teste:** Y5.

### 5. Baixa: documentação

- **`DEVELOPER.md:199`:** diz "chaves que são dado, como nomes e logins, aparecem como `<chave>`". Isso só vale para chaves com espaço, `@`, dígito inicial ou 8 dígitos, e para mapas. Um login ou primeiro nome de uma palavra num objeto que não é mapa aparece como nome de campo (Y1a, Y1b, `answers.Maria`). A especificação registra o resíduo (`:86`); o `DEVELOPER.md`, que é o que o operador lê, o contradiz.
- **Aviso da saída** (`auvo.fields.ts:424`) **e `DEVELOPER.md:199`:** pedem para "conferir cada valor", mas nomes também podem estar na coluna Campo.
- **Especificação** (`:86`): "um objeto interno cujas chaves variam de um item para outro" não é mapa no Y1b, cujas chaves variam (achado 1). A fórmula entre parênteses está certa, mas a frase de abertura promete mais.
- **Cabeçalho da saída** (`auvo.fields.ts:423`), **`DEVELOPER.md` e fragmento:** "apenas em campos de prioridade, situação, tipo, categoria, nível e SLA". A lista omite importância, impacto, urgência, criticidade, fase e etapa, que o código e a especificação (`:78`) aceitam.
- **Correção sugerida:**
  - no `DEVELOPER.md`, trocar a frase por algo como "chaves com espaço, `@` ou muitos dígitos, e as de mapas, aparecem como `<chave>`; um nome ou login de uma palavra num objeto pequeno aparece como campo";
  - no aviso da saída e no `DEVELOPER.md`, pedir para conferir "cada valor e cada nome de campo";
  - ajustar a lista de termos, ou trocar "apenas em campos de" por "em campos de opção, como".

## Experimentos

Os nomes de campo continuam hipóteses: não há documentação do Auvo no repositório, e a API real não pode ser chamada.

### Os do relatório anterior, contra o código novo

| Exp. | Saída agora (linhas relevantes) | Antes (`77b8f82`) |
|---|---|---|
| X1 | `authorType.description` "Atendente" ×6, `authorType.id` "1" ×6; `customerTypeDescription` "Condomínio" ×3 · "Síndica Joana Lima" ×3, `responsibleType` "Carlos Souza (técnico)" ×3 · "Equipe" ×3 (risco aceito); `userPrototype`, `clienteLogotipo`, `userTypeStatus`, `tipoCliente`, `user.type`, `userType2.name` e `userTypeObj.name` "não mostrados" | `userPrototype` e `clienteLogotipo` "Joana Lima" ×6; `authorType.description` oculto |
| X3 | tabela normal (ver achado anterior 1); `extraField` `1/6`; nenhum `<chave>`; o rótulo raro não aparece | 14 linhas `<chave>...`, sem valores, e `<chave>[].value «Status: falar com Joana no 51»` `1/1` |
| X3b | 45 linhas `tasks[].*`, com `taskStatus` "3" ×3 · "5" ×3 e as datas | `tasks[].<chave>`, uma linha só |
| X4 | `customFields[].value «Prioridade»` "Alta" ×5; `customFields[].value.id`/`.name` `1/1` e `customFields[].value[]` `2/2` "não mostrados", sem rótulo no caminho | `«Status: falar com Joana no 51».id`/`.name` e `«Tipo de defeito do Sr. Carlos»[]` |
| X5 | `customFields[].<chave>` `132/132` "não mostrados"; nada mais | `customFields[].<chave>.Joana Lima»` e `<chave>[Carlos Souza]»` |
| X6 | `customFields[].<chave>` "não mostrados" | "Carlos Souza" ×3 · "Joana Lima" ×3 |
| X6b | `customFields[].<chave>` e `customFields[].valor` "não mostrados"; sem campo à parte | `customFields[].valor «Prioridade»` "Alta" ×6 |
| X7 | `description`, `title`, `name` e `label` "não mostrados" | "Joana Fictícia" ×6 e "Sr. Carlos Lima" ×6 |
| X8 | `fileName` e `fullName` "não mostrados"; `description` "Contrato" ×6 · "Tipo de cadastro" ×6; `customFields[].value «Tipo de cadastro»` "Completo" ×6 | "contrato-joana.pdf" ×6 e "Joana Lima" ×6 |
| X9 | as cinco listas "não mostrados" | três listas com os nomes |
| X10 | ocultos só `aprovadores`, `destinatarios`, `inquilinos`, `keys`, `recipients` e `visitantes`; `imagens`, `participantes`, `proprietarios` e `titulares` continuam fora da lista (só pesam em listas personalizadas e campos de opção) | só `keys` oculto |
| X11 | `customFields[].value «Prioridade»` "Alta" ×3 · "Baixa" ×3; `defaultValue` "não mostrados" | `customFields[].defaultValue «Prioridade»` "Normal" ×6 |
| X12 | `description` "não mostrados" (rebaixado); `customFields[].value «Prioridade»` "Alta" ×3 · "Baixa" ×3 | igual |
| X13 | `answers.login0` a `answers.login31`, cada um com `.read`, `.readAt` e `.status` "Lido" ×3; `list[].map.k0` a `k33` (achado novo 1) | `answers.<chave>` e `list[].map.<chave>` |
| X14 | só `customFields[].value «Prioridade»` "Alta" ×3 | igual |
| X16 | 400 linhas e "+68 campo(s) além do limite" (as mesmas 35 chaves nos 3 chamados não são mais mapa) | 26 linhas e "+29 campo(s)" |

### Novos (`exp6.ts`), com o código novo e o de `77b8f82`

| Exp. | Entrada | Agora | Antes |
|---|---|---|---|
| Y1a | 3 chamados com `readBy` de 32 primeiros nomes iguais, valor data | `readBy.aline`, `readBy.joana`, `readBy.carlos`... 32 linhas, "só datas" | `readBy.<chave>` `96/96` |
| Y1b | 18 chamados: `readBy` com 18 nomes no 1º e 1 nome diferente em cada um dos outros (35 na amostra) | 35 linhas `readBy.<nome>`, `true ×1` cada | `readBy.<chave>` `35/35` |
| Y1c | 18 chamados, 1 nome diferente em cada (18 na amostra) | 18 linhas `readBy.<nome>` | igual (resíduo) |
| Y1d | 60 chamados, 2 nomes cada, de um grupo de 34 | `readBy.<chave>` `120/120` | igual |
| Y2 | `addressType: { description, value: "Rua das Flores 12" }`, `documentType: { name: "CPF", value: CPF }`, `contactTypes: [{ type, value: "Joana Lima" }, { type, value: e-mail }]`, `requesterType: { id, title: "Síndica Joana Lima" }`, `responsibleType: { id, name }`, `userTypes[].name`, `requester.userType.name`, `interactions[].authorType: { id, label, value }` | `addressType.value` "Rua das Flores 12" ×6; `contactTypes[].value` "Joana Lima" ×6 · +6 oculto(s); `requesterType.title` "Síndica Joana Lima" ×6; `responsibleType.name` "Carlos Souza" ×3 · "Técnico" ×3; `documentType.value` +6 oculto(s); `userTypes[].name` "Atendente" ×6; `authorType.label`/`.value` "Cliente" ×6; `requester.userType.name` "não mostrados" | tudo "não mostrados" |
| Y3 | 4 chamados com `{ description: "Prioridade", value: { id, name: "Alta", customFields: [{ description: "Tipo" ou, num chamado, "Status falar com Joana", value }] } }` | `customFields[].value.customFields[].value «Tipo»` "x" ×3; `«Prioridade».customFields[].value «Tipo»` não nasce (a 1ª passada não entra no campo à parte); nenhum "Joana" | os dois caminhos `«Tipo»`; nenhum "Joana" |
| Y3b | "Prioridade" em `description` em 2 chamados e em `name` em 1 | `customFields[].value «Prioridade»` "Alta" ×3 (conta 3 chamados) | — |
| Y4 | `{ id, name: "campo_12", description: "Prioridade", value }` | `name`, `description` e `value` "não mostrados"; sem campo à parte | `name` "campo_12" ×6; sem campo à parte |
| Y4b | `{ customFieldId, customFieldName: "Prioridade", customFieldDescription: "Prioridade do chamado", customFieldValue }` | `customFields[].customFieldValue «Prioridade»` "Alta" ×3 · "Baixa" ×3 | — |
| Y5 | 6 chamados; tarefa de 45 campos com objetos de 8 chaves; `closeDate` só nos 2 encerrados | sem `closeDate`; "+10 campo(s) além do limite de 400 linhas" | `closeDate` `2/6` "só datas" |
| X16b | 13 mapas, cada chamado com 35 chaves próprias (105 por mapa) | 26 linhas, 0 omitidas | 26 linhas, "+29 campo(s)" |

## Mutações e controles

O script troca trechos exatos (cada um precisa aparecer uma vez só, com o CRLF do arquivo) e roda o Vitest de `src/modules/integrations/auvo` e `src/cli`. Depois regrava o original byte a byte e confere o SHA-256. Nos controles, roda também o experimento indicado.

| Id | Mudança | Resultado |
|---|---|---|
| SH4 | `_shared.ts:91`: sem `process.exitCode = 1` na falha do comando | 1 teste falha |
| SH4b | `_shared.ts:83`: sem a saída 1 na configuração inválida | 1 teste falha |
| P4 | `auvo.fields.ts:172`: palavra de pessoa só no pai (ou no avô), não em todo o caminho | 1 teste falha |
| P8 | `:150`: sem o plural em `-eis` | 1 teste falha |
| P17 | `:171`: sem o `kindLabel` | 1 teste falha |
| P18 | `:366`: mapa com a união maior que o maior objeto (não o dobro) | 1 teste falha |
| P19 | `:256`: a raiz também conta como objeto | 1 teste falha |
| P20 | `:253`: com duas chaves de rótulo, a primeira mostra valores | 1 teste falha |
| P21 | `:285-290`: a segunda passada cria o campo à parte sem olhar a primeira | 2 testes falham |
| K4 (controle) | `:258` e `:366`: a média de chaves por objeto no lugar do maior | 180 verdes; Y1b vira `readBy.<chave>`; X3 e X3b sem `<chave>` (achado 1) |
| K5 (controle) | `:387`: corte pelos campos mais rasos primeiro | 180 verdes; Y5 mostra `closeDate` (achado 4) |
| K6 (controle) | `:171`: `kindLabel` sem `value`/`valor`/`title`/`titulo` | 180 verdes; Y2 esconde `addressType.value`, `contactTypes[].value`, `requesterType.title` e `authorType.value` (achado 2) |
| K7 (controle) | `:271`: campo à parte pela primeira chave de rótulo com termo de opção | 1 teste falha (`:343`, a lista de caminhos com `«`: 3 em vez de 2); Y4 mostra `«Prioridade»` (achado 3) |

## Conferido sem achado

- **Duas passadas:**
  - a contagem dos rótulos não depende do limite de campos guardados nem do estado do percurso, e os caminhos são os mesmos nas duas;
  - a única diferença é que a primeira não entra na resposta do campo à parte, então um campo personalizado aninhado dentro dela não ganha campo à parte próprio (Y3), o que é o lado seguro;
  - Y3b confirma a contagem por chamado com chaves de rótulo diferentes.
- **Chaves de rótulo e de valor:** `customerName`, `username` e `defaultValue` não casam com `CUSTOM_LABEL`/`CUSTOM_VALUE` (`:67-68`), e nenhuma palavra de pessoa cabe nos nomes aceitos.
- **Plural em `-eis`:** `niveis` → `nivel` e `imoveis` → `imovel` não são palavras de pessoa; `responsaveis` → `responsavel` é. Nenhum campo da D3 vira palavra de pessoa pelas palavras novas (X10).
- **Código de saída:** `runCommand` usa `loadEnv(opts.envSource)`, que cai em `process.env` quando o valor é `undefined` (`config/env.ts:163`). Os chamadores não mudam. O teste usa só valores fictícios (`*.invalid`, chave de 32 bytes fixos).
- **TypeScript e estilo:** nada de `any`, `console.*`, `TODO` ou `eslint-disable` no diff.
- **Especificação e changelog:** nenhum RF ou RN novo; o `SPEC.md` (versão e changelog) não muda.

## Checklist do AGENTS.md §6 (resumo)

- ✅ typecheck, lint e testes (180) sem erros; sem `console.log`, `any` ou `TODO` no diff.
- N/A rotas, `organization_id`, banco, ADR, variáveis de ambiente, auditoria, métricas e cache: o commit não toca nada disso.
- ⚠️ segredos e dados pessoais: nenhum segredo, mas a saída, que vai para um serviço de terceiros, ainda pode mostrar nomes em formatos improváveis (achados novos 1 e 2).
- ⚠️ documentação: atualizada, com os pontos do achado novo 5.

## Fora da revisão

- **API real do Auvo:** não chamada. O formato e o número de campos do chamado, das tarefas e dos campos personalizados são hipóteses em todos os experimentos.
- **CLI contra um banco com credencial:** não rodado, por regra desta revisão.
- **Suíte completa da API e CI:** não rodadas. Só os três comandos pedidos.
- **As 64 mutações do autor:** não refeitas. Rodei 9 mutações e 5 controles.
- **Alterações locais do mantenedor:** `apps/web/public/legacy/core.js`, `apps/web/public/questionarios/financeiro.html`, `apps/web/public/questionarios/index.html` e `apps/web/vite.config.ts`. Não são da branch e não foram tocadas nem revisadas.

**Recomendação:**
- **Os achados anteriores estão fechados**, com teste. O comando já responde à D3 no formato provável (X3, X3b, X11).
- **Antes de rodar em produção:**
  - o achado novo 1 (K4, ou o segundo maior objeto) e o 2 (K6) são uma linha cada e não quebram teste;
  - o 5 é texto: o operador precisa saber que a coluna Campo também pede conferência.
- **Os achados 3 e 4** são falsos ocultos em formatos menos prováveis. K5 é barato; K7 pede ajustar um teste.
- **Na hora de colar:**
  - conferir cada valor **e cada nome de campo**;
  - em especial, descrições de situação, campos de tipo de pessoa, rótulos dos campos personalizados e chaves de objetos com cara de nome ou login.
