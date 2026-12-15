# Revisão independente: segunda correção da branch `chore/auvo-ticket-fields` (decisão D3, comando `auvo:ticket-fields`)

**Commit revisado:** `e9a61ad` ("fix(api): keep people out of custom-field values in auvo:ticket-fields"), o único depois de `114a2cd`. Diff `git diff 114a2cd..e9a61ad`: 5 arquivos, +316 −79, em `apps/api/src/modules/integrations/auvo/auvo.fields.ts`, no teste dele, em `docs/spec/auvo-atendimentos.md`, no `DEVELOPER.md` e no fragmento `docs/changelog/unreleased/chore-auvo-ticket-fields.md`.

**O que ele corrige:** o achado médio e os cinco baixos do [relatório anterior](2026-12-15-chore-auvo-ticket-fields-correcao.md), mais a nota 3 dele (quebra de linha e "só datas"). Também traz regras novas, que nenhuma revisão tinha visto:
- exceção de tipo: a palavra de pessoa no próprio nome do campo é aceita antes de `type`/`tipo`/`kind` (`userType`, `authorType`, `customerType`);
- contagem de `true`/`false` em todo campo booleano;
- colapso dos objetos com mais de 30 chaves diferentes na amostra em `<chave>`, sem valores nos campos internos, já durante o percurso e depois por fusão;
- nos campos personalizados, a primeira chave de rótulo de cada item, e o rebaixamento permanente de um campo que uma vez não foi de opção;
- o campo à parte só com o rótulo em 3 chamados; os termos de opção no plural; o plural nas palavras de pessoa.

Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:**
- **O achado médio anterior está corrigido.** `customers[]`, `customersInfo`, `customersList` e os campos personalizados sob `customer`/`requester` não mostram mais nada (N2, N11 e `exp3`), e há teste (as mutações M9, M10 e M11 o derrubam).
- **Dos cinco baixos, um está corrigido e quatro em parte.** A nota 3 (quebra de linha e "só datas") está resolvida.
  - **Corrigido:** o 4 (chave de uma palavra), pelo colapso dos mapas e pelo registro na especificação.
  - **Em parte:** o 2 (o rótulo personalizado ainda chega à saída em menos de 3 chamados por outros caminhos: achado novo 2); o 3 (falsos ocultos: booleanos, `userType`, `customFieldDescription` e `priorities[]` resolvidos, `field.description`, `origin`, `importance`, `impact` e `statusKey` não); o 5 (a especificação ainda afirma a regra dos 3 chamados que o achado novo 2 fura); o 6 (F17, F20, F21, F28 e F29 agora derrubam testes, a SH4 continua verde).
- **Achados novos: nenhum alto, um médio e cinco baixos.**
  - **Médio:** o colapso dos mapas vale também para o próprio chamado e para objetos de campos fixos, como uma tarefa do Auvo. Se a amostra tiver mais de 30 chaves diferentes na raiz, a tabela inteira vira `<chave>`, sem nenhum valor, e a D3 não lê prioridade, situação nem datas (X3). De quebra, o filtro dos 3 chamados do rótulo personalizado deixa de valer, e um rótulo de um chamado só aparece no caminho.
  - **Baixos:** o rótulo personalizado em menos de 3 chamados aparece nos campos internos de uma resposta em objeto ou lista e depois da fusão (X4, X5); a "primeira chave de rótulo" nem sempre é o rótulo (X6 a X9); a exceção de tipo casa por trecho e amplia o risco aceito (X1); documentação; mutações verdes nas regras novas.
- **Booleanos e plural:** sem vazamento. A contagem de `true`/`false` não carrega nome, texto, contato nem documento (X2, X2b). O plural não esconde nenhum campo que importa à D3 (X10).
- **Risco aceito e avisado:** texto digitado num campo de opção, repetido em 3 chamados, aparece (N1, N7, N12 do relatório anterior). A exceção de tipo leva esse risco a campos com nome de pessoa (X1).

## Comandos rodados

Os comandos rodaram em `e9a61ad`, com as quatro alterações locais do mantenedor presentes (só em `apps/web`, fora do que esta branch toca). Os experimentos rodaram por scripts numa pasta temporária da sessão, fora do repositório, que importam `describeFields` e `formatFieldReport` de `auvo.fields.ts` pelo caminho absoluto, com `pnpm exec tsx`:
- `exp.ts` (E1 a E11) e `exp2.ts` (N1 a N13), os mesmos do relatório anterior;
- `exp3.ts` (`customersList` e `customerContacts`);
- `exp4.ts` (X1 a X14) e `exp5.ts` (X16).

As mutações rodaram por um script (`mutate.mjs`) que troca um ou mais trechos exatos (cada um precisa aparecer uma vez só, com o fim de linha CRLF do arquivo), roda o Vitest, regrava o arquivo original byte a byte e confere o SHA-256. Um segundo script (`mutate-exp.mjs`) aplicou três controles e rodou os experimentos com eles, com a mesma restauração. Nenhum comando chamou o Auvo real nem o CLI.

| Comando | Resultado |
|---|---|
| `pnpm exec tsc --noEmit -p .` (em `apps/api`) | ok (pelo `rtk bypass`: sem ele, o filtro de saída quebrou o caminho com espaço) |
| `pnpm exec eslint src test` (em `apps/api`) | ok, sem saída (idem) |
| `pnpm exec vitest run src/modules/integrations/auvo src/cli` | ok: 10 arquivos, 165 testes |
| `pnpm --filter @zartic360/api test` (na raiz) | ok: 74 arquivos, 893 testes e 12 pulados (eram 857 e 12) |
| `pnpm exec tsx exp.ts`, `exp2.ts`, `exp3.ts`, `exp4.ts` e `exp5.ts` | ver "Experimentos" |
| `node mutate.mjs` (49 mutações, três delas de controle) | ver "Mutações" |
| `node mutate-exp.mjs` (K1 com X3, K3 com X4, K2 com X6 e X6b) | ver "Mutações" |
| `sha256sum -c` de `auvo.fields.ts`, `auvo.fields.test.ts` e `src/cli/_shared.ts`, antes e depois | iguais |
| `git status --short` no fim | só as quatro alterações locais do mantenedor e este relatório |

## Experimentos

### Os do relatório anterior, contra o código novo

E1 a E11 (`exp.ts`): nenhum valor de pessoa ou texto livre aparece. O script acusa "202" no E8, que é a competência do cabeçalho, como antes.

N2 a N13 (`exp2.ts`), linhas relevantes de `formatFieldReport`:

| Exp. | Saída agora | Antes |
|---|---|---|
| N2 (`customers[]`, `customersInfo`, `users[]`, `contacts[]`) | `customers[].name`, `.description`, `.title`, `customersInfo.name`, `users[].name` e `contacts[].name`: todos "não mostrados". **Nada aparece** | "Carlos Souza" ×3 · "Joana Lima" ×3, "Síndica do bloco B" ×6, "Sra. Joana" ×6 |
| `exp3` (`customersList[]`, `customerContacts[]`) | os dois `.name` sem valores | `customersList[].name` "Joana Lima" ×4 |
| N3 (rótulos raros num chamado só) | `customFields[].description` "Prioridade" ×5 · +1 oculto(s); `customFields[].name` +1 oculto(s); só `customFields[].value «Prioridade»` com "Alta" ×5. **Nenhum rótulo raro no caminho** | `«Status: falar com Joana no 51»` e `«Tipo de defeito do Sr. Carlos»` com `1/1` |
| N4 (`name` rótulo e `description` resposta; `label` rótulo e `title` resposta) | `customFields[].description` e `.title` "não mostrados"; `.name` "Nome do síndico" ×6 e `.label` "Responsável no local" ×6 | "Joana Fictícia" ×6 e "Sr. Carlos Lima" ×6 |
| N5 (chaves de uma palavra) | as seis chaves continuam na coluna Campo, com "não mostrados" (objeto com até 30 chaves, limite registrado em `docs/spec/auvo-atendimentos.md:82`); `readBy.jsilva` e `readBy.mlima` agora mostram `true ×4 · false ×0` | as mesmas chaves |
| N6 (interações) | `interactions[].userType` e `.authorType` "Atendente" ×24 · "Cliente" ×12; `.isPublic` `true ×24 · false ×12`; `.type` e `attachments[].type` como antes; `.date` "só datas"; `.origin`, `.message`, `.userName`, `attachments[].name` e `.url` "não mostrados". Nenhum nome, mensagem, URL ou arquivo | `userType`, `authorType`, `origin` e `isPublic` "não mostrados" |
| N8 (campos personalizados em outros formatos) | `customFields[].customFieldDescription` "Prioridade" ×6 e `customFields[].customFieldValue «Prioridade»` "Alta" ×3 · "Baixa" ×3; `«Urgência».description` como antes; `field.description` continua "não mostrados"; "Prioridade do cliente" aparece como rótulo, sem campo à parte (palavra de pessoa, de propósito) | só `«Urgência»` |
| N9 (nomes fora do padrão) | `priorities[]` "Alta" ×3 · "Baixa" ×3; `isUrgent` `true ×3 · false ×3`; `slaBreached` `true ×2 · false ×4`; `nivelPrioridade` como antes; `tipoAtendimento`, `statusChamado`, `prioridadeChamado`, `importance`, `impact` e `statusKey` "não mostrados" | só `nivelPrioridade` |
| N10 (`status: "Aberto\n\| injetado \| x \|"`) | `\| status \| string \| 3/3 \| - \| "Aberto \| injetado \| x \|" ×3 \|`, numa linha só (o texto aparece por ser o risco aceito de N1) | a linha quebrava em duas |
| N11 (personalizados sob `customer` e `requester`) | `customer.customFields[].description`/`.value` e `requester.customFields[].description`/`.value` "não mostrados"; nenhum campo à parte | "Condomínio Solar" ×3 · "Edifício Aurora" ×3 e "Apto 51 Bloco B" ×6 |
| N13 (chaves `a1234567890`, `b11988887777` e de 41 caracteres) | `map.<chave>` com `9/9` | igual |

### Novos, sobre as regras novas

Os nomes de campo continuam hipóteses: não há documentação do Auvo no repositório, e a API real não pode ser chamada.

| Exp. | Entrada | Saída (linhas relevantes) |
|---|---|---|
| X1 | 6 chamados com `userTypeName`, `customerTypeDescription` ("Síndica Joana Lima" em 3), `responsibleType` ("Carlos Souza (técnico)" em 3), `ownerKind`, `userPrototype` e `clienteLogotipo` ("Joana Lima"), `documentType`, `emailType`, `contactKind`, `user.type`, `userType2.name`, `authorType: { id, description }`, `tipoCliente`, `userTypeStatus` | `customerTypeDescription` "Condomínio" ×3 · "Síndica Joana Lima" ×3; `responsibleType` "Carlos Souza (técnico)" ×3 · "Equipe" ×3; **`userPrototype` e `clienteLogotipo` "Joana Lima" ×6**; `userTypeName`, `ownerKind`, `documentType`, `emailType`, `contactKind` com as categorias; `user.type`, `userType2.name`, `authorType.description`, `tipoCliente` e `userTypeStatus` "não mostrados" (achado novo 4) |
| X2 | 3 chamados com `requester.isVip`/`hasDebt`, `customers[].active`/`defaulter`, `answers` com chaves de nome e e-mail e valor booleano, `status` ora `true`, ora "Aberto" | `requester.isVip` `true ×1 · false ×2`; `answers.<chave>` `true ×3 · false ×3`; `status` `true ×2 · false ×0 · +1 oculto(s)`. Nenhuma chave nem texto |
| X2b | 1 chamado com `requester: { name, hasDebt: true }` | `requester.hasDebt` `true ×1 · false ×0`; `requester.name` "não mostrados" |
| X3 | 6 chamados plausíveis com 31 chaves diferentes na raiz (uma delas, `extraField`, num só): `priority`, `status`, `closeDate`, `firstResponseDate`, `interactions[]`, `statusChanges[]`, `customFields[]` (com "Status: falar com Joana no 51" num chamado)... | **a tabela inteira colapsa**: `\| <chave> \| array, boolean, null, number, object, string \| 172/187 \| 27 (9999-99-99T99:99:99 ×27) \| true ×6 · false ×6 · demais não mostrados \|`, `<chave>[].date`, `<chave>[].status`... sem nenhum valor. **E aparece** `\| <chave>[].value «Status: falar com Joana no 51» \| string \| 1/1 \|` (achado novo 1) |
| X3-30 | os mesmos chamados com 30 chaves na raiz | a tabela normal: `status` "Aberto" ×3 · "Finalizado" ×3, `customFields[].value «Prioridade»` "Alta" ×3 · "Baixa" ×3, `interactions[].userType` "Atendente" ×6, as datas com formato. Nenhum rótulo raro |
| X3b | 6 chamados com `tasks: [<tarefa com 45 chaves, nomes da tarefa do Auvo: taskID, taskDate, checkInDate, checkOutDate, taskStatus, finished...>]` | `\| tasks[].<chave> \| boolean, number, string \| 270/270 \| 36 (9999-99-99T99:99:99 ×36) \| true ×3 · false ×3 · demais não mostrados \|`: check-in, check-out e situação da tarefa numa linha só (achado novo 1) |
| X4 | N3 com a resposta em objeto (`value: { id, name: "Sim" }`) e em lista (`value: ["x", "y"]`) | `customFields[].value «Status: falar com Joana no 51».id` e `.name` com `1/1`; `customFields[].value «Tipo de defeito do Sr. Carlos»[]` com `2/2`. **O rótulo raro aparece** (achado novo 2) |
| X5 | 34 chamados numa lista personalizada com mais de 30 chaves diferentes; rótulos "Prioridade.Joana Lima" e "Tipo [Carlos Souza]" num chamado cada | `customFields[].<chave>.Joana Lima»` e `customFields[].<chave>[Carlos Souza]»`, com `1/1` (achado novo 2) |
| X6 | `customFields: [{ "Qual o seu nome?": "Joana Lima" \| "Carlos Souza" }]` em 6 chamados | `\| customFields[].<chave> \| string \| 6/6 \| - \| "Carlos Souza" ×3 · "Joana Lima" ×3 \|` (achado novo 3) |
| X6b | `customFields: [{ "Nome do campo": "Prioridade", valor: "Alta" }]` | `customFields[].<chave>` "Prioridade" ×6 e `customFields[].valor «Prioridade»` "Alta" ×6 |
| X7 | N4 com a resposta antes do rótulo: `{ id, value, description: "Joana Fictícia", name: "Nome do síndico" }` e `{ id, value, title: "Sr. Carlos Lima", label: "Responsável no local" }` | `customFields[].description` "Joana Fictícia" ×6 e `customFields[].title` "Sr. Carlos Lima" ×6 (achado novo 3) |
| X8 | itens `{ id, fileName: "contrato-joana.pdf", description: "Contrato", value }` e `{ id, fullName: "Joana Lima", description: "Tipo de cadastro", value }` | `customFields[].fileName` "contrato-joana.pdf" ×6 e `customFields[].fullName` "Joana Lima" ×6; `description` "não mostrados" (achado novo 3) |
| X9 | `customRecipients[].name`, `customApprovers[].name`, `destinatariosPersonalizados[].nome`, `customUsers[].name`, `customContacts[].name` | os três primeiros mostram os nomes ("Carlos Souza" ×3 · "Joana Lima" ×3...); `customUsers` e `customContacts` ficam ocultos (achado novo 3) |
| X10 | 24 campos `<palavra>Status` em 3 chamados | `keysStatus` oculto (plural de `key`, certo). Todos os outros mostram "Aberto": `atendimentos`, `interactions`, `interacoes`, `tasks`, `tarefas`, `tickets`, `chamados`, `changes`, `responses`, `respostas`, `teams`, `equipes`, `lines`, `notes`, e também `imagens`, `recipients`, `inquilinos`, `visitantes`, `participantes`, `aprovadores`, `proprietarios`, `titulares`, `destinatarios` |
| X11 | `{ id, description: "Prioridade", defaultValue: "Normal", value: "Alta" \| "Baixa" }` | `customFields[].defaultValue «Prioridade»` "Normal" ×6; o valor real fica em `customFields[].value`, "não mostrados" (nota 2) |
| X12 | 6 chamados com "Prioridade" em `description`; num deles, `{ name: "Observação", description: "Joana Lima" }` | `customFields[].description` "não mostrados" (rebaixado); `customFields[].value «Prioridade»` continua com "Alta" ×3 · "Baixa" ×3 |
| X13 | mapa de 32 logins com objetos `{ status, read, readAt }`, e lista com mapas de 32 chaves | `answers.<chave>` `96/96`, `.read` `true ×48 · false ×48`, `.readAt` só datas, `.status` "não mostrados"; `list[].map.<chave>` `99/99`. Nenhuma chave nem valor |
| X14 | o rótulo "Status do Sr. Joaquim" 3 vezes num só chamado, "Prioridade" em 3 chamados | só `customFields[].value «Prioridade»`; o rótulo repetido no mesmo chamado não conta como 3 |
| X16 | 13 objetos de 35 chaves cada, em 3 chamados | 26 linhas (`grupoN` e `grupoN.<chave>`), mas a saída diz "+29 campo(s) além do limite de 400 linhas, não listados" (nota 3) |

## Mutações

Vitest de `src/modules/integrations/auvo` e `src/cli` em todas. Os arquivos têm CRLF, e o script converte os trechos antes de procurar; todas as 49 foram aplicadas.

| Mutação | Resultado |
|---|---|
| M1: `auvo.fields.ts:155`, sem a exceção de tipo | 1 teste falha ("palavra de pessoa no caminho bloqueia...") |
| M2: `:155`, exceção para qualquer termo de opção (`userStatus` passaria) | 1 teste falha (o mesmo) |
| M3: `:50`, `KIND_FIELD` sem a âncora `$` | **verde** (achado novo 6) |
| M4: `:153`, palavra de pessoa só no pai direto, não em todo o caminho | **verde** (achado novo 6) |
| M5: `:141`, sem plural | 1 teste falha |
| M6: `:141`, plural só com `-s` | 1 teste falha (`addresses`) |
| M7: `:141`, plural só com `-es` | 1 teste falha (`customers`) |
| M8: `:64`, sem `responsaveis` | **verde** (achado novo 6) |
| M9: `:143`, lista personalizada por trecho (`/custom\|personaliz/`) | 1 teste falha ("lista com "custom" no meio de outra palavra...") |
| M10: `:217`, lista personalizada sem conferir o caminho | 1 teste falha (o mesmo) |
| M11: `:217`, conferindo só o nome da própria lista | 1 teste falha (o mesmo) |
| M12: `:217`, objeto (não só lista) também é personalizado | **verde** (achado novo 6) |
| M13: `:161`, chave de rótulo sem a checagem de palavra de pessoa | **verde** (achado novo 6) |
| M14: `:161`, chave de rótulo sem exigir texto | **verde** (achado novo 6) |
| M15: `:230`, toda chave de rótulo é de opção, não só a primeira | 1 teste falha ("rótulo em menos de 3 chamados...; só a primeira chave...") |
| M16: `:210`, sem o rebaixamento permanente | 1 teste falha (o mesmo) |
| M17: `:335`, campo à parte sem os 3 chamados do rótulo | 1 teste falha (o mesmo) |
| M18: `:245`, rótulo contado por ocorrência, não por chamado (X14) | **verde** (achado novo 6) |
| M19: `:56`, `CUSTOM_LABEL` ancorado no começo | 1 teste falha ("outro formato...") |
| M20: `:57`, `CUSTOM_VALUE` ancorado no começo | 1 teste falha (o mesmo) |
| M21: `:240`, rótulo sem juntar espaços | verde. Sem efeito no conteúdo: `cell()` já troca as quebras de linha |
| M22: `:31`, `MAX_KEYS_PER_OBJECT` 30 → 300 | 2 testes falham |
| M23: `:31`, 30 → 34 | **verde** (achado novo 6) |
| M24: `:227`, sem esconder as chaves além do limite durante o percurso | 1 teste falha ("as chaves além do limite já entram ocultas...") |
| M25: `:318`, fusão sem tirar `choice` do campo renomeado | 1 teste falha ("campos internos não mostram valores...") |
| M26: `:178`, `mergeAcc` sem tirar `choice` | verde. Sem efeito nos experimentos: o campo que recebe a fusão já foi renomeado ou é `<chave>` |
| M27: `:319`, fusão sem refazer o pai | 1 teste falha (o total de `readBy.<chave>`) |
| M28: `:328`, fusão sem juntar as contagens dos pais | **verde** (achado novo 6) |
| M29: `:311`, sem a fusão no fim | 3 testes falham |
| M30: `:308`, `collapse` descarta o resto do caminho | 1 teste falha |
| M31: `:251`, além do limite de 400, o percurso para | 1 teste falha ("no máximo 400 campos...") |
| M32: `:269-273`, booleano tratado como texto | 3 testes falham |
| M33: `:270-271`, `true` e `false` trocados | 2 testes falham |
| M34: `:374`, saída sem os booleanos | 1 teste falha |
| M35: `:336`, `choice` sem exigir texto ou número | verde. Equivalente na saída: um campo de opção sem texto não tem valor para mostrar |
| M36: `:379`, sem "demais não mostrados" | 1 teste falha |
| M37: `:40`, sem o plural de prioridade | 2 testes falham |
| M38: `:41`, sem o plural de situação (`statuses`, `situacoes`, `states`, `estados`) | **verde** (achado novo 6) |
| M39: `:363`, `cell()` sem trocar quebra de linha | 1 teste falha |
| M40: `:381`, sem "só datas" | 1 teste falha |
| F17 (do relatório anterior): `:146`, `safeKey` sem a checagem de 8 dígitos | 1 teste falha (era verde) |
| F20: `:241`, rótulo sem a cara de dado pessoal | 1 teste falha (era verde) |
| F21: `:241`, rótulo sem o limite de 40 caracteres | 1 teste falha (era verde) |
| F28: `:275`, data em campo de opção tratada como valor | 1 teste falha (era verde) |
| F29: `:43-44`, sem `category`, `level`, `urgency`, `severity` e as formas em português | 8 testes falham (era verde) |
| SH4: `src/cli/_shared.ts`, `runCommand` sem `process.exitCode = 1` | **verde**, como antes (nota 5 do relatório anterior; este commit não toca o `_shared.ts`) |
| K1 (controle): sem fusão na raiz (`prefix !== ''` em `:226` e `:311`) | verde. Com ele, o X3 volta à tabela normal e o rótulo raro some |
| K2 (controle): `<chave>` nunca é chave de rótulo (`&& safe === key` em `:230`) | verde. Com ele, o X6 fica "não mostrados", e o X6b continua com `«Prioridade»` |
| K3 (controle): o filtro do rótulo também nos campos internos (por prefixo, em `:334`) | verde. Com ele, o X4 não mostra mais os rótulos raros |

Cada mutação foi restaurada pelo próprio script, que confere o SHA-256 do arquivo regravado. No fim, `sha256sum -c` confere os três arquivos com os valores de antes.

## Achados anteriores

### 1. Média: a exceção dos campos personalizados furava a regra de pessoa — **corrigido**

- **Lista personalizada por palavra** (`auvo.fields.ts:143`): `custom` ou `personalizado(s)`/`personalizada(s)` como palavra inteira. `customers` e `customizations` não contam mais.
- **Caminho conferido** (`:217`): a lista só é personalizada sem palavra de pessoa em nenhum trecho do caminho. O campo à parte só nasce de uma lista assim (`:232`).
- **Plural** (`:141`): a palavra sem `-s` ou `-es` final também conta (`customers`, `addresses`, `clientes`).
- **Experimentos:** N2, N11 e `exp3` não mostram mais nada.
- **Testes:** `auvo.fields.test.ts:176-200` e `:260-277`. M5, M6, M7, M9, M10 e M11 os derrubam.

### 2. Baixa: o rótulo no caminho dispensava os 3 chamados, e uma resposta numa chave de rótulo aparecia — **corrigido em parte**

- **Os 3 chamados** (`:244-245` e `:333-335`): o campo à parte conta os chamados distintos do rótulo e sai da tabela abaixo de 3. N3 não mostra mais os rótulos raros, e X14 confirma a contagem por chamado.
- **A primeira chave de rótulo** (`:160-161` e `:230`) e o **rebaixamento** (`:209-210`): no N4, `description` e `title` ficam "não mostrados".
- **Testes:** `auvo.fields.test.ts:279-299`. M15, M16 e M17 os derrubam.
- **Resta:** o filtro olha só o caminho exato do campo à parte, antes da fusão. Os campos internos de uma resposta em objeto ou lista e os caminhos depois da fusão ainda levam o rótulo raro à saída (achado novo 2). A escolha da chave de rótulo depende da ordem e do nome das chaves (achado novo 3).

### 3. Baixa: falsos ocultos em campos que importam à D3 — **corrigido em parte**

- **Resolvidos:**
  - booleanos com a contagem (`isPublic`, `isUrgent`, `slaBreached`: N6, N9);
  - `userType` e `authorType` pela exceção de tipo (N6);
  - `customFieldDescription`/`customFieldValue`, pelas chaves que terminam no termo (N8);
  - `priorities[]` e os outros plurais (N9).
- **Restam:**
  - `{ field: { description }, value }` (N8);
  - `origin`, `importance`, `impact` e `statusKey` (N6, N9);
  - o termo no começo do nome (`tipoAtendimento`, `statusChamado`), agora registrado na especificação (`docs/spec/auvo-atendimentos.md:78`), como a revisão anterior sugeriu como alternativa;
  - a exceção de tipo só vale no próprio nome: `authorType: { id, description }` e `user.type` ficam ocultos (X1, achado novo 4).
- **Falso oculto novo, maior que estes:** o colapso da raiz (achado novo 1).

### 4. Baixa: a chave de uma palavra que é dado passava como nome de campo — **corrigido**

- Um objeto com mais de 30 chaves diferentes na amostra vira `<chave>`, já durante o percurso (`:225-227`) e depois por fusão (`:300-329`). X13 confere os totais e a falta de valores num mapa aninhado.
- O caso de um objeto pequeno (`answers.Maria`, N5) ficou como limite registrado na especificação (`:82`).
- **Testes:** `auvo.fields.test.ts:333-357`. M22, M24, M25, M27, M29 e M30 os derrubam.
- **Mas** o limite vale também para a raiz e para objetos de campos fixos (achado novo 1).

### 5. Baixa: a documentação omitia os rótulos e afirmava regras que a exceção furava — **corrigido em parte**

- O cabeçalho da saída (`auvo.fields.ts:366`), o `DEVELOPER.md:199` e o fragmento (linha 3) mencionam "os rótulos dos campos personalizados".
- A regra de pessoa da especificação (`docs/spec/auvo-atendimentos.md:79`) agora vale para os campos personalizados.
- **Resta:** a especificação (`:81`) diz que o campo à parte aparece "se o rótulo estiver em 3 chamados ou mais", e o achado novo 2 fura isso. Outros pontos da documentação estão no achado novo 5.

### 6. Baixa: regras novas sem teste — **corrigido em parte**

- F17, F20, F21, F28 e F29 agora derrubam testes (`auvo.fields.test.ts:359-362`, `:301-305`, `:34-48` e `:93-101`).
- Os controles F33 e F35, que mostravam o achado 1 sem teste, viraram M9 e M10, e falham.
- **Resta:** a SH4 (`runCommand` sem a saída 1), que este commit não toca. E há mutações verdes nas regras novas (achado novo 6).

### Notas do relatório anterior

- **Nota 1 (risco aceito):** continua igual. A exceção de tipo o leva a campos com nome de pessoa (achado novo 4).
- **Nota 3 (quebra de linha e "só datas"):** resolvida. `cell()` troca `\r` e `\n` por espaço (`:363`, N10), e um campo só com datas mostra "só datas" (`:381`). M39 e M40 derrubam os testes.
- **Nota 4 (efeito dos `search*` no Auvo):** continua sem confirmação; este commit não toca o cliente.
- **Nota 5 (SH4):** continua.

## Achados novos

### 1. Média: o colapso dos mapas vale para o próprio chamado e para objetos de campos fixos

- **Onde:**
  - `apps/api/src/modules/integrations/auvo/auvo.fields.ts:31`: `MAX_KEYS_PER_OBJECT = 30`;
  - `:219-227`: as chaves de cada prefixo são contadas também para o prefixo `''`, a raiz do chamado. Passadas 31, as outras já entram como `<chave>`;
  - `:310-312`: todo prefixo com mais de 30 chaves vira mapa, inclusive `''`. A fusão (`:313-329`) troca então o primeiro trecho de **todos** os caminhos por `<chave>` e tira `choice` de todos;
  - `:333-335`: o filtro dos 3 chamados do rótulo procura `customLabels` pelo caminho depois da fusão, e o mapa guarda o caminho de antes.
- **Cenário** (X3):
  - a conta é de chaves **diferentes na amostra inteira**: uma chave opcional que aparece num chamado só também soma;
  - com 31 chaves na raiz, a saída tem 14 linhas: `<chave>`, `<chave>.id`, `<chave>[].date`, `<chave>[].status`... Prioridade, situação, interações, mudanças de situação, datas de abertura e encerramento e campos personalizados ficam juntos, sem nenhum valor. Com 30 chaves (X3-30), a mesma amostra dá a tabela normal;
  - na mesma saída aparece `<chave>[].value «Status: falar com Joana no 51» | string | 1/1`: o rótulo de um chamado só, que o código novo devia esconder.
- **O mesmo um nível abaixo** (X3b): uma tarefa do Auvo dentro de `tasks[]`, com 45 chaves, vira uma linha só, `tasks[].<chave>`, com `checkInDate`, `checkOutDate`, `taskStatus` e `finished` misturados.
- **Por que é plausível:**
  - a própria sync lê ao menos 15 campos diferentes da tarefa do Auvo (`auvo.operations.ts`: `taskID`, `taskDate`, `checkInDate`, `checkOutDate`, `questionnaires`, `report`...), e a tarefa tem bem mais;
  - o chamado do AuvoDesk, com os detalhes que a amostra pede (`interactions`, `statusChanges`, `customFields`, `tasks`) somados aos campos de cabeçalho, de responsável e de cliente, pode passar de 30;
  - o comentário do relatório anterior ("um objeto de campos fixos não chega a isso") era uma suposição sobre objetos internos, não sobre o chamado.
- **Por que média:** não vaza valor; falha para o lado seguro. Mas, se acontecer em produção, a saída não responde à D3, e o mantenedor precisa de uma mudança de código, um deploy e outra rodada, justamente o custo que o comando existe para evitar. E o efeito colateral reabre o achado 2 anterior.
- **Correção sugerida:**
  - não aplicar o limite à raiz (`''`). O controle K1 faz isso em duas linhas, mantém os 165 testes verdes e devolve a tabela normal no X3;
  - para objetos internos, tratar como mapa só quando as chaves variam entre os objetos (por exemplo, a união das chaves passa de 30 **e** do dobro do maior objeto visto), ou subir o limite acima do tamanho de uma tarefa do Auvo. A primeira opção muda o teste de `auvo.fields.test.ts:333-343`, que usa o mesmo mapa nos 3 chamados;
  - aplicar o filtro dos 3 chamados antes da fusão, pelo caminho original (ver achado novo 2);
  - **testes:** X3 e X3b.

### 2. Baixa: o rótulo personalizado em menos de 3 chamados ainda chega à saída

- **Onde:** `auvo.fields.ts:243` (o rótulo entra no caminho), `:257-267` (os campos internos de uma resposta em objeto ou lista ganham caminhos próprios), `:307` (o `collapse` corta o caminho no primeiro `.` ou `[`), `:333-335` (o filtro olha só o caminho exato).
- **Resposta em objeto ou lista** (X4): o campo à parte sai da tabela, mas os internos ficam: `customFields[].value «Status: falar com Joana no 51».id` e `.name` (`1/1`), `customFields[].value «Tipo de defeito do Sr. Carlos»[]` (`2/2`). É o N3 do relatório anterior com outro formato de resposta. Lista de opções múltiplas e resposta `{ id, description }` (N8) são formatos plausíveis.
- **Depois da fusão:**
  - com a raiz colapsada, o caminho muda e o filtro não acha o rótulo (X3, achado novo 1);
  - com `.` ou `[` no rótulo, o `collapse` troca só o começo por `<chave>` e deixa o resto: `customFields[].<chave>.Joana Lima»` e `customFields[].<chave>[Carlos Souza]»` (X5).
- **Por que baixa:** o rótulo ainda passa pelas outras regras (termo de opção, até 40 caracteres, sem palavra de pessoa nem cara de dado pessoal), como no achado 2 anterior.
- **Correção sugerida:**
  - contar os rótulos numa primeira passada e criar o campo à parte, na segunda, só para os que chegam a 3 chamados. Assim os internos nem nascem. A alternativa menor é o controle K3 (filtro por prefixo), que resolve o X4 e mantém os testes verdes, somada a filtrar antes da fusão;
  - trocar `.`, `[` e `]` do rótulo por espaço antes de pôr no caminho;
  - **testes:** X4 e X5.

### 3. Baixa: a "primeira chave de rótulo" nem sempre é o rótulo

- **Onde:** `auvo.fields.ts:56` (`CUSTOM_LABEL` pelo fim do nome), `:160-161` (`customLabelKey`), `:230` (a chave de rótulo é de opção mesmo quando vira `<chave>`).
- **Casos:**
  - **ordem** (X7): com a resposta antes do rótulo (`{ id, value, description: <resposta>, name: <rótulo> }`), a resposta vira o rótulo e aparece: "Joana Fictícia" ×6, "Sr. Carlos Lima" ×6;
  - **sufixo amplo** (X8): `fileName` e `fullName` terminam em `name` e contam como rótulo: "contrato-joana.pdf" ×6, "Joana Lima" ×6;
  - **`<chave>`** (X6): uma chave fora do formato de nome que termina num termo de rótulo (`"Qual o seu nome?"`) vira `<chave>` e é de opção. "Joana Lima" ×3 · "Carlos Souza" ×3 aparecem, sem texto digitado num campo de opção: o nome se repete porque o mesmo solicitante abre vários chamados. Antes, nada sob `<chave>` era de opção;
  - **papel de pessoa fora da lista** (X9): `customRecipients[]`, `customApprovers[]` e `destinatariosPersonalizados[]` são listas personalizadas, e os nomes aparecem. `PERSONAL_WORDS` não tem `recipient`, `approver`, `destinatario` e afins (X10).
- **Por que baixa:** todos dependem de um formato ou de um nome de lista diferente do mais provável (`{ id, description: <rótulo>, value }` em `customFields`), como o achado 2 anterior.
- **Correção sugerida:**
  - num item com duas ou mais chaves de rótulo com texto, nenhuma delas é de opção na própria linha; o campo à parte continua usando a primeira, porque o rótulo dele passa pelas regras mais duras;
  - `<chave>` nunca é chave de rótulo (controle K2: o X6 fica oculto, o X6b continua com `«Prioridade»`, e os testes ficam verdes);
  - restringir `CUSTOM_LABEL` aos nomes exatos e aos com prefixo `customField`/`field` (`customFieldDescription`), em vez de qualquer nome terminado em `name`;
  - **testes:** X6, X7 e X8.

### 4. Baixa: a exceção de tipo casa por trecho do nome e amplia o risco aceito

- **Onde:** `auvo.fields.ts:50` (`KIND_FIELD` testado no nome juntado, pelo fim) e `:155`.
- **Por trecho** (X1): `userPrototype` e `clienteLogotipo` terminam em `type`/`tipo` sem ter o termo como palavra. A palavra de pessoa deixa de bloquear, e "Joana Lima" ×6 aparece. Os nomes são improváveis; o `CHOICE_FIELD` já casava assim antes, mas a palavra de pessoa protegia esses casos.
- **Risco aceito ampliado** (X1): `customerTypeDescription` "Síndica Joana Lima" ×3 e `responsibleType` "Carlos Souza (técnico)" ×3. É o texto digitado e repetido da nota 1 anterior, agora em campos com nome de pessoa, que antes ficavam ocultos.
- **Falso oculto:** a exceção só vale no próprio nome. `authorType: { id, description }`, `user.type` e `userType.name` ficam ocultos, enquanto `authorType: "Atendente"` aparece. A especificação diz isso ("no próprio nome do campo"), mas a D3 só lê o tipo de autor se ele vier como texto.
- **Correção sugerida:**
  - testar o termo de tipo como a última palavra do nome (ou a penúltima, quando a última é um sufixo de rótulo), e não como fim do nome juntado;
  - se valer para a D3, aceitar a exceção também no pai direto de um rótulo genérico (`authorType.description`);
  - na documentação ao operador, citar os campos de tipo de pessoa entre os que pedem atenção ao colar.

### 5. Baixa: documentação

- **Especificação** (`docs/spec/auvo-atendimentos.md`):
  - `:81` afirma "se o rótulo estiver em 3 chamados ou mais", e o achado novo 2 fura isso;
  - `:82` descreve o colapso como "um mapa por nome ou login", mas o código o aplica a qualquer objeto, inclusive o chamado (achado novo 1);
  - o rebaixamento permanente (uma chave que uma vez guardou a resposta não volta a ser rótulo) está só no comentário do código (`auvo.fields.ts:209`), e não na especificação nem no cabeçalho do módulo.
- **`DEVELOPER.md:199`:** não cita a contagem de `true`/`false` nem a troca de chaves por `<chave>`, que o operador vai ver na tabela.
- **Fragmento:** a linha 2 diz que a saída traz a contagem de `true` e `false`, e a linha 3 diz que os outros campos mostram "só tipos, preenchimento e formato das datas". As duas se contradizem.
- **Correção sugerida:** ajustar os três textos depois das correções dos achados 1 e 2.

### 6. Baixa: mutações verdes nas regras novas

- **M3:** `KIND_FIELD` sem a âncora `$`. Muda `userTypeStatus` (palavra de pessoa, tipo e situação), que nenhum teste usa.
- **M4:** palavra de pessoa só no pai direto. Nenhum teste tem a palavra dois níveis acima de um campo de opção (`requester.status.description`). A reescrita de `isChoiceField` neste commit tocou essa regra.
- **M8:** `responsaveis` pode sair da lista. O plural tira só `-s` e `-es`, então essa palavra só é reconhecida por estar escrita na lista, e nenhum teste a usa.
- **M12:** o código exige uma **lista** personalizada (`prefix.endsWith('[].')`), mas nenhum teste usa `customFields` como objeto.
- **M13:** a chave de rótulo sem a checagem de palavra de pessoa (`{ customerName: "Joana", description: "Prioridade" }` mostraria o nome).
- **M14:** a chave de rótulo sem exigir texto.
- **M18:** o rótulo contado por ocorrência, e não por chamado (X14).
- **M23:** o limite de chaves pode ir de 30 a 34 sem teste falhar. Os testes usam 30 e 35.
- **M28:** os totais dos campos internos de um mapa fundido (`answers.<chave>.status`) não são conferidos.
- **M38:** o plural de situação (`statuses`, `situacoes`, `states`, `estados`). O teste de tabela traz só `priorities`.
- **SH4:** ver o achado 6 anterior.
- **Controles K1, K2 e K3:** verdes. Nenhum teste fixa os achados novos 1 a 3, e as correções sugeridas não quebram teste.
- **Equivalentes, sem achado:** M21, M26 e M35 (ver a tabela).

## Notas

### 1. Booleanos e plural: sem vazamento

- **Booleanos:** a contagem vale para todo campo, também sob pessoa e sob `<chave>` (X2, X13). Ela diz quantos chamados têm `true`, mas não diz de quem. Com um chamado só, `requester.hasDebt: true ×1` (X2b) é um fato sobre o solicitante daquele chamado, e o nome dele não aparece.
- **Plural:** `isPersonalWord` (`:141`) tira um `-s` ou um `-es`. Nenhuma palavra dos campos que importam à D3 vira palavra de pessoa por isso (X10). Ficam de fora os plurais irregulares (`imagens`) e os papéis que não estão na lista (`recipients`, `inquilinos`, `visitantes`, `aprovadores`, `destinatarios`). Isso só pesa nas listas personalizadas (achado novo 3) e num campo de opção sob essas palavras, cujos valores continuam sujeitos às regras de valor.

### 2. `defaultValue` vira o campo à parte

`CUSTOM_VALUE` (`:57`) casa pelo fim do nome, e `customField` usa a primeira chave que casa (`:238`). Num item `{ description: "Prioridade", defaultValue: "Normal", value: "Alta" }`, o campo à parte é `customFields[].defaultValue «Prioridade»`, com "Normal" ×6, e o valor real fica oculto (X11). Não vaza nada, mas pode levar a D3 a ler a prioridade padrão como a real. Preferir `value`/`valor`/`answer` exatos antes dos que só terminam no termo resolve.

### 3. A contagem de campos além do limite é feita antes da fusão

`omitted` (`:197` e `:202-204`) guarda caminhos de antes da fusão. Com 13 mapas de 35 chaves (X16), a saída tem 26 linhas e ainda diz "+29 campo(s) além do limite de 400 linhas, não listados", e as chaves não guardadas não entram nos totais do `<chave>` do mapa delas. Não vaza nada; a mensagem engana.

### 4. O risco aceito continua

O cabeçalho da saída (`:367`) avisa sobre o texto digitado num campo de opção. A especificação (`:83`) pede atenção às descrições de situação, e o `DEVELOPER.md` não repete isso. Com a exceção de tipo, `customerTypeDescription`, `responsibleType` e afins entram na mesma lista.

## Conferido sem achado

- **Achado médio anterior:** N2, N11 e `exp3` não mostram nada; os testes novos o fixam.
- **Rebaixamento permanente** (`:209-210`): uma chave que num item guarda a resposta não volta a ser rótulo (N4, X12). O campo à parte continua lendo a prioridade (X12).
- **Rótulo repetido no mesmo chamado:** conta como um chamado (X14).
- **Mapas aninhados:** os totais e a falta de valores estão certos em `answers.<chave>.*` e `list[].map.<chave>` (X13), e as chaves dos mapas não aparecem.
- **Campos personalizados no formato provável:** `{ id, description, value }` e `{ customFieldId, customFieldDescription, customFieldValue }` mostram o rótulo e o valor das opções (N8, X3-30).
- **E1 a E11:** nenhum nome, texto livre, coordenada ou documento.
- **TypeScript e estilo:** nada de `any`, `console.*`, `TODO` ou `eslint-disable` no diff.
- **Especificação e changelog:** nenhum RF ou RN novo; o fragmento tem o nome da branch, e o `SPEC.md` (versão e changelog) não muda.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ `pnpm --filter @zartic360/api typecheck` (`tsc --noEmit -p .`) sem erros.
- ✅ lint sem erros.
- ✅ testes: 74 arquivos, 893 passaram e 12 pulados.
- ✅ sem `console.log`, `any` ou `TODO` no diff.

**Segurança**
- N/A `config.access`: nenhuma rota nova ou alterada.
- N/A `organization_id`: nenhuma consulta nova.
- ⚠️ nenhum segredo em resposta, log, auditoria ou URL; mas a saída, que vai para um serviço de terceiros, ainda pode mostrar um rótulo raro (achados novos 1 e 2) e nomes em formatos improváveis de campo personalizado (achado novo 3).
- ✅ entradas do CLI validadas (sem mudança nesta correção).

**Banco**
- N/A migration, nomes e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: nenhuma rota mudou.
- ⚠️ especificação atualizada, com o fragmento, mas com os pontos do achado novo 5.
- N/A ADR: nenhuma decisão arquitetural mudou.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

**Operação**
- N/A auditoria: o comando não grava nada, de propósito.
- N/A logs e métricas: nenhuma integração nova.
- N/A cache: nenhum.

## Fora da revisão

- **API real do Auvo:** não chamada. O formato e o número de campos do chamado, das tarefas, das interações e dos campos personalizados são hipóteses em todos os experimentos.
- **CLI contra um banco com credencial:** não rodado, por regra desta revisão.
- **Alterações locais do mantenedor:** `apps/web/public/legacy/core.js`, `apps/web/public/questionarios/financeiro.html`, `apps/web/public/questionarios/index.html` e `apps/web/vite.config.ts`. Não são da branch e não foram tocadas nem revisadas.
- **CI no GitHub:** não rodada.

**Recomendação:**
- **O achado médio anterior está fechado com teste**, e as regras novas de booleanos e plural não abrem vazamento.
- **Achado novo 1:** vale corrigir antes de rodar o comando em produção. Tirar a raiz do colapso são duas linhas (controle K1); o critério para objetos internos pede uma decisão.
- **Achados novos 2 e 3:** pequenos, cabem no mesmo commit, com os testes X3 a X8.
- **Achados novos 4 a 6:** ajustes de regra, texto e teste.
- **Na hora de colar:** conferir cada valor, em especial descrições de situação, os campos de tipo de pessoa e os rótulos dos campos personalizados. Se a tabela vier cheia de `<chave>`, é o achado novo 1, e não um formato estranho do Auvo.
