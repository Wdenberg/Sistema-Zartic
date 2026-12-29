# Revisão independente: correção da branch `chore/auvo-ticket-fields` (decisão D3, comando `auvo:ticket-fields`)

**Commit revisado:** `66e0bdd` ("fix(api): show ticket values only for repeated choice fields (D3 review)"), o único depois de `0a3f575`. Diff `git diff 0a3f575..66e0bdd`: 15 arquivos, +554 −303, em `apps/api`, `DEVELOPER.md`, `docs/spec/auvo-atendimentos.md` e no fragmento `docs/changelog/unreleased/chore-auvo-ticket-fields.md`.

**O que ele corrige:** os achados 1 a 7 e as notas 8 e 11 do [relatório anterior](2026-12-15-chore-auvo-ticket-fields.md).

Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:**
- **Os sete achados anteriores estão corrigidos, dois deles em parte.**
  - **Achado 1 (alto):** cada valor agora precisa aparecer em 3 chamados distintos. E3, E3b e E9 não mostram mais nenhum valor raro, e o `Math.max(1, …)` saiu.
  - **Achado 2 (médio):** a lista negra virou lista de permissão. E1, E2 e E4 não mostram nenhum nome nem texto livre.
  - **Achado 3 (médio):** só a amostra pede interações, mudanças de situação e campos personalizados, e o valor de um campo personalizado de opção ("Prioridade") vira um campo à parte. A sync continua com o filtro antigo. O efeito real de cada `search*` no Auvo continua sem confirmação (nota 4).
  - **Achado 4 (baixo), em parte:** `state`, `fase`, `criticidade`, `firstResponseSla` e `exceptionKind` aparecem, e um valor longo esconde só a si mesmo. Restam a amostra pequena (E10) e outros falsos ocultos que importam à D3 (achado novo 3).
  - **Achado 5 (baixo):** a chave com espaço, `@`, dígito no início ou 8 dígitos vira `<chave>`, o total sai certo, e há limite de 400 linhas. A chave de uma palavra só ainda passa (achado novo 4).
  - **Achado 6 (baixo), em parte:** a garantia virou aviso. Mas o texto omite os rótulos dos campos personalizados, e a especificação afirma duas regras que a exceção desses campos fura (achado novo 5).
  - **Achado 7 (baixo):** as mutações equivalentes a F3, F13, F14, F16, F19, R1 e SH1 agora derrubam testes, e a regra da F21 saiu. Restam mutações verdes nas regras novas (achado novo 6).
- **Achados novos: nenhum alto, um médio e cinco baixos.**
  - **Médio:** a exceção dos campos personalizados fura a regra de pessoa. Por um lado, `CUSTOM_PARENT` casa por trecho, então `customers[]` conta como lista de campos personalizados, e os nomes dos clientes aparecem quando se repetem (N2). Por outro, o valor de um campo personalizado sob `requester` ou `customer` aparece, porque o campo à parte é gravado como opção sem olhar o caminho (N11).
  - **Baixos:** o rótulo personalizado no caminho dispensa os 3 chamados, e uma resposta guardada em `description`/`title` aparece como rótulo (N3, N4); falsos ocultos que importam à D3 (N6, N8, N9); chave de uma palavra que é dado (N5); documentação incompleta sobre os rótulos; mutações verdes.
- **Sync sem regressão:** `listOperations` não pede os detalhes nem aceita carga incompleta. Os testes conferem o filtro exato da sync e o da amostra, e as mutações C1, C3, C4, G2 e G3 os derrubam.
- **Risco aceito e avisado:** texto digitado num campo de opção, repetido em 3 chamados, aparece (N1, N7, N12). A terceira linha da saída e o `DEVELOPER.md` pedem a conferência de cada valor.

## Comandos rodados

Os comandos rodaram em `66e0bdd`, com as quatro alterações locais do mantenedor presentes (só em `apps/web`, fora do que esta branch toca). Os experimentos rodaram por scripts na pasta temporária da sessão, fora do repositório: `exp.ts` (E1 a E11) e `exp2.ts` (N1 a N13) importam `describeFields` e `formatFieldReport` de `auvo.fields.ts` pelo caminho absoluto, com `pnpm exec tsx`. As mutações rodaram por um script (`mutate.mjs`) que troca um trecho exato (e confere que ele aparece uma vez só), roda o Vitest, regrava o arquivo original byte a byte e confere o SHA-256. Nenhum comando chamou o Auvo real nem o CLI.

| Comando | Resultado |
|---|---|
| `pnpm exec tsc --noEmit -p .` (em `apps/api`) | ok |
| `pnpm exec eslint src test` (em `apps/api`) | ok, sem saída |
| `pnpm exec vitest run src/cli src/modules/integrations/auvo src/modules/operations test/integration/auvo.test.ts` | ok: 13 arquivos, 168 testes |
| `pnpm --filter @zartic360/api test` (na raiz) | ok: 74 arquivos, 857 testes e 12 pulados (eram 73 e 845: +1 arquivo, `_shared.test.ts`) |
| `pnpm exec tsx exp.ts`, `exp2.ts` e `exp3.ts` (este só com `customersList` e `customerContacts`) | ver "Experimentos" e o achado novo 1 |
| `node mutate.mjs` (46 mutações, duas delas de controle) | ver "Mutações" |
| `sha256sum` dos cinco arquivos mutados, antes e depois | iguais |
| `git status --short` no fim | só as quatro alterações locais do mantenedor e este relatório |

## Experimentos

### Os do relatório anterior, contra o código novo

Mesmas entradas de E1 a E11 (`exp.ts`). Saída de `formatFieldReport`, linhas relevantes.

| Exp. | Saída agora | Antes |
|---|---|---|
| E1 (`status.changedBy`, `statusChangedBy`, `team.leader`, `teamMember`, `priorityUpdatedBy`) | todos "não mostrados"; `status.description` mostra "Aberto" ×6 · "Fechado" ×6, e `status.id` "0" ×6 · "1" ×6. **Nenhum nome** | 6 nomes |
| E2 (`closedBy`, `finishedBy`, `attendedBy`, `resolvedBy`, `lastModifiedBy`) | os cinco "não mostrados" | 10 nomes |
| E3 (3 chamados, valores só no terceiro) | `complemento`, `referencia`, `vehicle`, `attendedBy` e `closedBy` com `1/3` e "não mostrados" | os 5 valores com `×1` |
| E3b (1 chamado) | `subject`, `local`, `closedBy` e `solicitacao` com `1/1` e "não mostrados" | os 4 valores |
| E9 (30 chamados, um valor raro em cada campo) | `\| status \| … \| "Aberto" ×20 · "Fechado" ×9 · +1 oculto(s) \|`, `\| type \| … \| "Corretiva" ×29 · +1 oculto(s) \|`; `local` "não mostrados" | os valores raros |
| E4 (`subject`, `assunto`, `motivo`, `tasks[].orientation`) | os quatro "não mostrados" | texto com nome |
| E5 (chaves com nome, e-mail e telefone) | `\| answers.<chave> \| string \| 12/12 \| - \| não mostrados \|` | chaves na coluna Campo, `4/0` |
| E6 (`lat`, `lng`, `coords`) | os três "não mostrados" | coordenadas |
| E7 (controle) | tudo "não mostrados" | nada vazava |
| E8 (`ramal`, `rg`, `apto`, `placa`) | os quatro "não mostrados". O script acusou "202", mas é a competência `2026-11` do cabeçalho, não um valor | ramal, apto, placa |
| E10 (6 chamados) | `state` e `priority`: "+6 oculto(s)" (3 e 4 valores em 6 chamados, nenhum em 3); `fase`: "Concluído" ×3 · "Em Andamento" ×3; `situacao`: "Aberto" ×5 · +1 oculto(s); `criticidade.description`: "Alta" ×3 · "Baixa" ×3; `customFields[].description`: "Prioridade" ×6; `customFields[].value «Prioridade»`: "Alta" ×3 · "Baixa" ×3 | nada da prioridade ou da situação |
| E11 (10 chamados) | `criticidade`, `exceptionKind` e `firstResponseSla` com os valores; `firstResponseDate` `5/10` e o formato | ocultos como dado pessoal |

### Novos, sobre os caminhos que a lista de permissão aceita

Os nomes de campo são hipóteses: não há documentação do Auvo no repositório, e a API real não pode ser chamada.

| Exp. | Entrada | Saída (linhas relevantes) |
|---|---|---|
| N1 | 30 chamados; em 3, `status: "Aguardando MARIA SOUZA"`, `type: "Ligar p/ Joana ramal 4021"` e `priority: "Sr. Carlos 3333-444"` | os três aparecem com `×3`. **Risco aceito e avisado** (nota 1). O telefone de 7 dígitos passa pela cara do valor |
| N2 | 6 chamados com `customers: [{ id, name: "Joana Lima" ×3 \| "Carlos Souza" ×3, description: "Síndica do bloco B", title: "Sra. Joana" }]`, `customersInfo: { name: "Joana Lima" }`, `users: [{ name, status }]` e `contacts: [{ type, value, name }]` | `\| customers[].name \| … \| "Carlos Souza" ×3 · "Joana Lima" ×3 \|`, `customers[].description` "Síndica do bloco B" ×6, `customers[].title` "Sra. Joana" ×6, `customersInfo.name` "Joana Lima" ×6. `users[].name` e `contacts[].name` ficam ocultos. **Vazam os nomes** (achado novo 1) |
| N3 | 5 chamados com o campo personalizado "Prioridade"; 1 com `{ description: "Status: falar com Joana no 51", value: "Sim" }`; 1 com `{ name: "Tipo de defeito do Sr. Carlos", value: "x" }` | `customFields[].description` conta o rótulo raro como oculto (`"Prioridade" ×5 · +1 oculto(s)`), mas aparecem as linhas `customFields[].value «Status: falar com Joana no 51» \| string \| 1/1` e `customFields[].value «Tipo de defeito do Sr. Carlos» \| string \| 1/1`. **O rótulo aparece num chamado só** (achado novo 2) |
| N4 | 6 chamados com `{ id, name: "Nome do síndico", description: "Joana Fictícia", value: 15 }` e `{ id, label: "Responsável no local", title: "Sr. Carlos Lima", value: 1 }` | `customFields[].description` "Joana Fictícia" ×6 e `customFields[].title` "Sr. Carlos Lima" ×6, além dos rótulos "Nome do síndico" e "Responsável no local". **A resposta guardada numa chave de rótulo aparece** (achado novo 2) |
| N5 | 4 chamados com `answers: { Maria, joana_souza, "maria-lima", ABC1D23 }` e `readBy: { jsilva, mlima }` | as seis chaves aparecem na coluna Campo (`answers.Maria`, `readBy.jsilva`…), com "não mostrados" (achado novo 4) |
| N6 | 12 chamados com 3 interações cada: `message`, `userName`, `userType` e `authorType` ("Atendente" \| "Cliente"), `origin`, `isPublic`, `date`, `type`, `attachments[]` | só `interactions[].type` ("Comentário" ×24 · "Abertura" ×12) e `attachments[].type` ("image/jpeg") mostram valores. Nenhum nome nem texto. `userType`, `authorType`, `origin` e `isPublic` ficam "não mostrados" (achado novo 3) |
| N7 | 12 chamados com 3 mudanças de situação: `statusId`, `status`, `previousStatus`, `date`, `userId`, `userName`, `observation`; `statusDescription` "Finalizado - cliente Joana ausente" em 3 | `status`, `previousStatus` e `statusId` com os valores; `userName` e `observation` ocultos. `statusDescription` mostra "Finalizado - cliente Joana ausente" ×3 (o risco aceito de N1) |
| N8 | 6 chamados com campos personalizados em outros formatos: `{ customFieldId, customFieldDescription, customFieldValue }`, `{ field: { description }, value }`, `{ name: "Prioridade do cliente", value }` e `{ description: "Urgência", answer: { id, description } }` | só o último vira campo à parte (`customFields[].answer «Urgência».description`: "Alta" ×3 · "Baixa" ×3). `customFieldDescription`, `customFieldValue` e `field.description` ficam "não mostrados". "Prioridade do cliente" aparece como rótulo, mas sem o campo à parte (achado novo 3) |
| N9 | 6 chamados com `tipoAtendimento`, `statusChamado`, `prioridadeChamado`, `nivelPrioridade`, `importance`, `impact`, `statusKey`, `priorities[]`, `isUrgent`, `slaBreached` | só `nivelPrioridade` mostra os valores; os outros ficam "não mostrados" (achado novo 3) |
| N10 | 3 chamados com `status: "Aberto\n\| injetado \| x \|"` | a linha da tabela quebra em duas (nota 3) |
| N11 | 6 chamados com `customer.customFields: [{ description: "Categoria", value: "Condomínio Solar" ×3 \| "Edifício Aurora" ×3 }]` e `requester.customFields: [{ description: "Tipo de unidade", value: "Apto 51 Bloco B" }]` | `customer.customFields[].description` e `requester.customFields[].description` ficam ocultos (palavra de pessoa), mas `customer.customFields[].value «Categoria»` mostra "Condomínio Solar" ×3 · "Edifício Aurora" ×3, e `requester.customFields[].value «Tipo de unidade»` mostra "Apto 51 Bloco B" ×6. **A regra de pessoa não vale aqui** (achado novo 1) |
| N12 | 6 chamados com `situation.description` ("Aguardando a síndica Joana" ×3 \| "Cliente ausente na visita" ×3) e `statusChange.title` | `situation.description` mostra os dois textos (o risco aceito de N1); `statusChange.title` fica oculto (pai `statuschange` não é opção) |
| N13 | chaves `a1234567890`, `b11988887777` e uma de 41 caracteres | as três viram `map.<chave>`, com `9/9` |

## Mutações

Vitest de `src/modules/integrations/auvo`, `src/cli` e `test/integration/auvo.test.ts` nas `F*`; dos três mais `src/modules/operations` nas `C*` e `G*`; de `test/integration/auvo.test.ts` e `src/modules/integrations/auvo` na R1; de `src/cli` nas `SH*`.

| Mutação | Resultado |
|---|---|
| F1: `auvo.fields.ts:129`, sem a checagem de palavra de pessoa no caminho | 1 teste falha ("palavra de pessoa no caminho bloqueia até um campo de opção") |
| F2: `:129`, palavra de pessoa só no último trecho | 1 teste falha (o mesmo) |
| F3: `:132`, rótulo genérico com qualquer ancestral de opção | 1 teste falha ("rótulo genérico só vale quando o pai direto é campo de opção") |
| F4: `:34`, `CHOICE_FIELD` sem a âncora `$` | 1 teste falha (o mesmo) |
| F5: `:132`, sem o rótulo genérico | 3 testes falham |
| F6: `:132`, sem o rótulo de campo personalizado | 1 teste falha ("campos personalizados: …") |
| F7: `:29`, `MIN_TICKETS_PER_VALUE` 3 → 1 | 1 teste falha ("valor raro não aparece…") |
| F8: `:29`, 3 → 2 | 1 teste falha (o mesmo) |
| F9: `:229`, ocorrências no lugar de chamados distintos | 1 teste falha (o mesmo) |
| F10: `:229`, valor sem a cara de e-mail, telefone ou documento | 1 teste falha ("em campo de opção, valor com cara de e-mail…") |
| F11: `:56`, cara pessoal só com 11 dígitos (era 8) | 1 teste falha (o mesmo) |
| F12: `:56`, sem a checagem de `@` | 1 teste falha (o mesmo) |
| F13: `:27`, `MAX_VALUE_LENGTH` 40 → 400 | 1 teste falha (o mesmo) |
| F14: `:26`, `MAX_SHOWN_VALUES` 20 → 200 | 1 teste falha ("no máximo 20 valores por campo…") |
| F15: `:109`, nomes sem tirar acentos | 2 testes falham |
| F16: `:122`, chaves sem saneamento | 1 teste falha ("chaves que não parecem nome de campo viram `<chave>`…") |
| F17: `:122`, `safeKey` sem a checagem de 8 dígitos | **verde** (achado novo 6) |
| F18: `:54`, `SAFE_KEY` aceita espaço | 1 teste falha |
| F19: `:172`, rótulo personalizado sem a checagem de palavra de pessoa | 1 teste falha |
| F20: `:172`, rótulo personalizado sem a cara de e-mail, telefone ou documento | **verde** (achado novo 6) |
| F21: `:172`, rótulo personalizado sem o limite de 40 caracteres | **verde** (achado novo 6) |
| F22: `:173`, rótulo personalizado sem termo de opção | 1 teste falha |
| F23: `:174`, campo à parte sem `choice` | 1 teste falha |
| F24: `:162`, sem o campo à parte | 1 teste falha |
| F25: `:24`, `MAX_FIELDS` 400 → 4000 | 1 teste falha |
| F26: `:160`, `<chave>` com o total pelo pai | 1 teste falha |
| F27: `:210`, o mesmo chamado contado várias vezes | 1 teste falha ("valor raro não aparece…") |
| F28: `:199`, data em campo de opção tratada como valor | **verde** (achado novo 6) |
| F29: `:32`, sem `category`, `categoria`, `level`, `nivel`, `urgency`, `urgencia`, `severity` e `severidade` | **verde** (achado novo 6) |
| F30: `:50`, `PERSONAL_WORDS` sem `by` | 1 teste falha |
| F31: `:51`, `PERSONAL_WORDS` sem `leader` | verde. Sem efeito na prática: `team.leader` não tem termo de opção e fica oculto de qualquer jeito |
| F32: `:252`, sem escapar `\|` | 1 teste falha |
| F33 (controle): `:39`, `CUSTOM_PARENT` só com `customfields` ou `personaliz` | verde: nenhum teste fixa o defeito do achado novo 1, e a correção sugerida não quebra teste |
| F35 (controle): `:170`, `customField` sai quando o caminho tem palavra de pessoa | verde: idem |
| C1: `auvo.client.ts:133`, `searchInteractions` sempre `true` | 2 testes falham: o filtro da sync no cliente e "a sync continua sem os detalhes dos chamados" |
| C2: `:135`, amostra sem `searchCustomFields` | 1 teste falha: o da amostra |
| C3: `:199`, toda leitura de chamados com os detalhes | 2 testes falham: os mesmos de C1 |
| C4: `:243`, toda leitura vira amostra (a sync aceita carga incompleta) | 2 testes falham: "limite padrão de 40 páginas" e "a sync continua recusando a carga…" |
| G1: `auvo.gateway.ts:48`, amostra sem `ticketDetails` | 1 teste falha: o da amostra |
| G2: `:46`, `listOperations` com `ticketDetails` | 1 teste falha: "a sync continua sem os detalhes dos chamados" |
| G3: `:46`, `listOperations` com `sample` | 1 teste falha: "a sync continua recusando a carga…" |
| R1: `auvo.repository.ts:45`, `organizationsWith` sem filtrar o provedor | 1 teste de integração falha |
| SH1: `_shared.ts:106`, `UPSTREAM_ERROR` cai em "Erro inesperado" | 1 teste falha |
| SH2: `:107`, sem o log da causa dos 5xx | 2 testes falham |
| SH3: `:114`, erro inesperado sem log | 1 teste falha |
| SH4: `:87`, `runCommand` sem `process.exitCode = 1` | **verde** (nota 5) |

Os arquivos têm fim de linha CRLF. Na primeira rodada, sete mutações com quebra de linha no trecho (F15, F22, C4, R1, SH2, SH3 e SH4) não acharam o trecho e não alteraram nada. Foram repetidas com o fim de linha certo, e os resultados acima são os da segunda rodada. Cada mutação foi restaurada pelo próprio script, que confere o SHA-256 do arquivo regravado. No fim, `sha256sum -c` confere os cinco arquivos com os valores de antes.

## Achados originais

### 1. Alta: um valor que aparecia uma única vez era impresso — **corrigido**

- **Regra nova** (`auvo.fields.ts:207-218` e `:229`): cada valor guarda quantos chamados distintos o têm (`tickets`, com `lastTicket` para não contar duas vezes o mesmo chamado). Só aparece com `tickets >= MIN_TICKETS_PER_VALUE` (3). O `Math.max(1, …)` saiu.
- **Experimentos:** E3, E3b e E9 não mostram mais nada raro. No E9, o campo mostra os valores repetidos e conta o raro: `"Aberto" ×20 · "Fechado" ×9 · +1 oculto(s)`. É o formato que o relatório anterior sugeriu.
- **Repetição dentro de um chamado:** um valor repetido 3 vezes nas interações de um só chamado não conta como 3 chamados (teste em `auvo.fields.test.ts:97-110`; a mutação F27 o derruba).
- **Testes:** `auvo.fields.test.ts:91-117` cobre E9, os limites de 2 e 3 chamados e a competência com um chamado só. F7, F8 e F9 derrubam o teste.
- **Exceção:** o rótulo de campo personalizado que vai para o caminho não passa por essa regra (achado novo 2).

### 2. Média: nomes de pessoa e texto livre passavam pelas listas de nomes de campos — **corrigido**

- **Lista de permissão** (`auvo.fields.ts:31-41` e `:127-133`). Um valor só aparece quando o campo é de opção:
  - o próprio nome termina num termo de opção, com ou sem `Id`/`Name`/`Description`/`Code`;
  - ou é um rótulo genérico cujo **pai direto** é de opção;
  - ou é um rótulo de campo personalizado.
- **Palavra de pessoa:** qualquer trecho do caminho com uma palavra de pessoa, inteira, bloqueia o campo (`:129`). As palavras saem do camelCase e ficam sem acento.
- **Experimentos:** E1, E2 e E4 não mostram nada; `status.description` e `priorityId` continuam aparecendo.
- **Testes:** `auvo.fields.test.ts:119-151` (E1, E2 e E4 juntos) e `:153-167` (palavra de pessoa bloqueia campo de opção). F1, F2, F3, F4 e F30 derrubam os testes.
- **Exceção:** a regra de pessoa não vale para o campo à parte dos personalizados nem para `customers` (achado novo 1).

### 3. Média: a amostra podia não trazer o primeiro atendimento e o encerramento — **corrigido**

- **Filtro:** `operationFilter` ganhou `ticketDetails` (`auvo.client.ts:122-139`), que liga `searchInteractions`, `searchCustomFields` e `searchStatusChanges`. Só `sampleTickets` passa `ticketDetails: true` (`auvo.gateway.ts:47-48`). `searchModifications` continua `false`.
- **Testes:**
  - `auvo.client.test.ts:145-153` compara o filtro da sync com `toEqual`, todos os `search*` de detalhe em `false`;
  - `auvo.service.test.ts:216-225` compara o filtro da amostra com `toEqual`;
  - `auvo.service.test.ts:242-249` confere que a sync não pede os detalhes.
  - C1, C2, C3, G1 e G2 derrubam os testes.
- **Campos personalizados:** o rótulo aparece, e o valor de um rótulo de opção vira o campo `customFields[].value «Prioridade»` (E10).
- **Não confirmado:** o efeito de cada `search*` no Auvo. A sugestão do relatório anterior, de conferir na documentação do Auvo antes de rodar em produção, continua valendo (nota 4).

### 4. Baixa: falsos ocultos escondiam prioridade e situação — **corrigido em parte**

- **Resolvidos:** `state`, `fase`, `estado`, `situação` e `criticidade` são termos de opção; os nomes são comparados por palavra, e não por trecho, então `criticidade`, `firstResponseSla` e `exceptionKind` aparecem (E11); um valor longo esconde só a si mesmo (`situacao`: "Aberto" ×5 · +1 oculto(s), E10). Testes em `auvo.fields.test.ts:48-89`.
- **Restam:**
  - **amostra pequena:** com 6 chamados, `priority` (4 valores) e `state` (3 valores) ficam "+6 oculto(s)" (E10). A sugestão de avisar no resumo não foi feita. Com o padrão de 3 páginas (até 30 chamados), o caso é menos provável, e o "+N oculto(s)" mostra que o campo existe;
  - outros falsos ocultos, em campos que importam à D3 (achado novo 3).

### 5. Baixa: as chaves dos objetos eram impressas como vinham — **corrigido**

- **Saneamento** (`auvo.fields.ts:54` e `:122`): uma chave fora de `SAFE_KEY` (letra ou `_` no início, depois letras, dígitos, `_` ou `-`, até 40 caracteres) ou com 8 dígitos ou mais vira `<chave>`. Como `chave` é palavra de pessoa, nada sob `<chave>` vira campo de opção.
- **Total:** as chaves que viram `<chave>` somam as ocorrências (`parent: null`, `:160`). O E5 agora dá `12/12`.
- **Limite:** 400 linhas, com "+N campo(s) além do limite" (`:24`, `:144-147`, `:269`).
- **Testes:** `auvo.fields.test.ts:227-243`. F16, F18, F25 e F26 derrubam os testes.
- **Resta:** a chave de uma palavra só, que parece nome de campo e pode ser dado (achado novo 4).

### 6. Baixa: o cabeçalho e a documentação prometiam mais do que o código fazia — **corrigido em parte**

- **Cabeçalho** (`auvo.fields.ts:255-256`): a garantia virou a regra e um aviso ("Confira cada valor antes de compartilhar: um texto digitado num campo de opção aparece se estiver repetido").
- **`DEVELOPER.md:199`, especificação (`docs/spec/auvo-atendimentos.md:74-84`) e fragmento:** descrevem a lista de permissão, a regra dos 3 chamados, o filtro só na amostra e o `<chave>`.
- **Resta:** o cabeçalho, o `DEVELOPER.md` e o fragmento omitem os rótulos dos campos personalizados, e a especificação afirma duas regras que a exceção desses campos fura (achado novo 5).

### 7. Baixa: proteções sem teste — **corrigido**

| Mutação anterior | Equivalente agora | Resultado |
|---|---|---|
| F3: opção olhando todo o caminho | F3: rótulo genérico com qualquer ancestral de opção | testes falham |
| F13: valor único | F7 e F8: `MIN_TICKETS_PER_VALUE` 1 e 2 | testes falham |
| F14: limite de 20 valores | F14 | teste falha |
| F16: telefone de 8 a 10 dígitos | F11 | teste falha |
| F19: nomes sem tirar acentos | F15 | testes falham |
| F21: nome próprio de duas palavras | a regra saiu (lista de permissão) | N/A |
| R1: `organizationsWith` sem filtrar o provedor | R1 | teste de integração falha |
| SH1: `UPSTREAM_ERROR` em `_shared.ts` | SH1, sobre o `reportCliError` extraído | teste falha |

Restam mutações verdes nas regras novas (achado novo 6).

### Notas do relatório anterior

- **Nota 8 (organizações de todos os tenants):** resolvida. A especificação registra que o comando, sem principal, lista as organizações com o provedor `auvo`, e que nenhuma rota usa a listagem (`docs/spec/auvo-atendimentos.md:83`).
- **Nota 11 (log no stdout e journal):** resolvida pela orientação. O `DEVELOPER.md:199` manda copiar só a tabela, a partir de "Chamados do Auvo", e avisa que a saída fica no journal. O log continua no stdout.
- **Notas 9, 10 e 12:** continuam valendo. A sync não regrediu (ver "Achados novos" e as mutações C e G).

## Achados novos

### 1. Média: a exceção dos campos personalizados fura a regra de pessoa

- **Onde:**
  - `apps/api/src/modules/integrations/auvo/auvo.fields.ts:39`: `CUSTOM_PARENT = /(custom|personaliz)/`, testado sobre o nome do pai juntado (`joined`), por trecho;
  - `:132`: `(CUSTOM_LABEL.test(key) && CUSTOM_PARENT.test(parent))` torna de opção qualquer `name`, `description`, `title`, `label`… sob esse pai;
  - `:162` e `:174`: `customField()` grava o campo à parte com `choice = true`, sem passar pela checagem de pessoa do caminho (`:129`).
- **Caso A, `customers`** (N2):
  - `PERSONAL_WORDS` (`:43-53`) tem `customer`, mas não o plural. `customers` passa pela checagem de pessoa;
  - e `customers` contém `custom`, então `CUSTOM_PARENT` o toma por lista de campos personalizados. `customers[].name`, `.description` e `.title` viram campos de opção;
  - a repetição não protege: o mesmo cliente abre vários chamados. No N2, "Joana Lima" ×3 e "Carlos Souza" ×3 aparecem, e `customersInfo.name` também;
  - o mesmo vale para qualquer pai cujo nome contenha `custom` sem ter `customer` como palavra. Conferido: `customersList[].name` mostra "Joana Lima" ×4, e `customerContacts[].name` fica oculto, porque ali `customer` é palavra.
- **Caso B, campo personalizado sob pessoa** (N11):
  - `requester.customFields[].description` fica oculto, porque `requester` é palavra de pessoa;
  - mas `requester.customFields[].value «Tipo de unidade»` mostra "Apto 51 Bloco B" ×6, e `customer.customFields[].value «Categoria»` mostra os nomes dos condomínios;
  - o rótulo passa (`:172`, sem palavra de pessoa nele), e o caminho não é conferido.
- **Cenário:** o comando existe para descobrir campos que ninguém conhece. Um chamado do AuvoDesk com o cliente ou o solicitante como lista (`customers`) ou com os campos personalizados do cliente embutidos mostra nomes e endereços na saída que o mantenedor cola num assistente de IA. A especificação diz o contrário: "um campo deixa de ser de opção quando alguma palavra do caminho indica pessoa (… `customer` …)".
- **Por que média:** como o achado 2 anterior, depende de nomes de campo que não dá para confirmar sem a API real. Mas é um defeito da própria regra nova, e o caso A não precisa de texto digitado: o nome do cliente se repete naturalmente.
- **Correção sugerida:**
  - testar `CUSTOM_PARENT` por palavra: `wordsOf(pai)` contém `custom`, `personalizado(s)` ou `personalizada(s)`. `customFields` e `camposPersonalizados` continuam valendo, e `customers` deixa de valer;
  - em `customField()`, sair quando `segmentsOf(prefix).some(hasPersonalWord)`;
  - tratar o plural em `hasPersonalWord`: conferir também a palavra sem o `s` ou `es` final (`customers`, `users`, `clientes`, `contacts`, `requesters`);
  - **testes:** N2 e N11.

### 2. Baixa: rótulos de campos personalizados: o do caminho dispensa os 3 chamados, e uma resposta numa chave de rótulo aparece

- **Onde:** `auvo.fields.ts:40` (`CUSTOM_LABEL`), `:132`, `:166-175` (`customField`).
- **O rótulo no caminho** (N3):
  - o texto do rótulo entra no nome do campo à parte, `customFields[].value «<rótulo>»`, assim que aparece, mesmo num chamado só;
  - a linha `customFields[].description` do mesmo rótulo segue a regra dos 3 chamados e o conta como oculto. As duas linhas discordam;
  - no N3, "Status: falar com Joana no 51" e "Tipo de defeito do Sr. Carlos" aparecem com `1/1`. Basta ter um termo de opção como palavra, até 40 caracteres e nenhuma palavra de pessoa.
- **A chave de rótulo** (N4):
  - qualquer `name`, `description`, `title`, `label`, `question` ou `campo` num item de lista personalizada conta como rótulo, e os valores dela não passam pela checagem de palavra de pessoa;
  - o formato dos campos personalizados do Auvo não é conhecido. Se o item for `{ name: <rótulo>, description: <resposta> }`, a resposta aparece como rótulo: no N4, "Joana Fictícia" ×6 e "Sr. Carlos Lima" ×6.
- **Por que baixa:** no formato mais provável (`{ id, description: <rótulo>, value }`), o rótulo é configuração da empresa, e o problema não aparece. Os dois casos dependem de um formato diferente.
- **Correção sugerida:**
  - criar o campo à parte só quando o rótulo estiver em 3 chamados ou mais; antes disso, contar o valor no campo `customFields[].value` genérico;
  - num item com mais de uma chave de rótulo, tratar como rótulo só a primeira e deixar as outras fora da lista de opção;
  - **testes:** N3 e N4.

### 3. Baixa: falsos ocultos em campos que importam à D3

- **Quem escreveu a interação** (N6):
  - o primeiro atendimento costuma ser a primeira interação do atendente, não a do cliente;
  - `interactions[].userType` e `authorType` ficam ocultos pela palavra de pessoa (`user`, `author`), e `origin` está fora da lista;
  - os booleanos nunca mostram a contagem (`isPublic`, `isUrgent`, `slaBreached`), embora `true`/`false` não seja dado pessoal.
- **Campos personalizados em outro formato** (N8):
  - `{ customFieldDescription, customFieldValue }` e `{ field: { description }, value }` ficam "não mostrados", rótulo e valor;
  - o rótulo de opção com palavra de pessoa ("Prioridade do cliente") aparece, mas sem o campo à parte.
- **Nomes fora do padrão** (N9): o termo no começo (`tipoAtendimento`, `statusChamado`, `prioridadeChamado`), o plural (`priorities[]`), `importance`, `impact` e `statusKey` (a palavra `key` é de pessoa).
- **Por que baixa:** o campo aparece na tabela, com tipos e preenchimento, e as datas sempre mostram o formato. O mantenedor sabe que o campo existe, mas pode precisar de outra rodada para ler os valores.
- **Correção sugerida:**
  - mostrar a contagem de `true` e `false` em todo campo booleano;
  - aceitar como termo de opção, depois de uma palavra de pessoa, `type` e `kind` no fim do nome (`userType`, `authorType`), com as mesmas regras de valor. Isso muda o teste de `customerType` (`auvo.fields.test.ts:156`), então vale decidir;
  - nos campos personalizados, aceitar chaves que **terminam** em `description`, `name` ou `label` como rótulo e em `value` como valor (`customFieldDescription`, `customFieldValue`);
  - aceitar o termo de opção no começo do nome (`tipo…`, `status…`, `prioridade…`), já que o português põe o termo antes;
  - alternativa mais barata: listar esses casos na especificação, para o mantenedor saber ler "não mostrados".

### 4. Baixa: a chave de uma palavra que é dado passa como nome de campo

- **Onde:** `auvo.fields.ts:54` (`SAFE_KEY`) e `:122`.
- **Cenário** (N5): um objeto com chaves que são dados de uma palavra só: `answers: { Maria, joana_souza, "maria-lima", ABC1D23 }`, `readBy: { jsilva, mlima }`. As seis chaves aparecem na coluna Campo. Só os valores ficam ocultos.
- **Por que baixa:** os chamados do Auvo usam listas de objetos, e a especificação descreve a regra exatamente como ela é ("com espaço, `@`, começando por dígito").
- **Correção sugerida:** quando um mesmo objeto pai tiver muitas chaves diferentes na amostra (por exemplo, mais de 30), trocar todas por `<chave>`; um objeto de campos fixos não chega a isso. Ou registrar o caso na especificação.

### 5. Baixa: a documentação omite os rótulos dos campos personalizados e afirma regras que a exceção deles fura

- **O que aparece e não está no texto:**
  - os rótulos dos campos personalizados aparecem como valores, qualquer que seja o assunto ("Nome do síndico", "Bloco", teste em `auvo.fields.test.ts:207`);
  - o cabeçalho (`auvo.fields.ts:255`), o `DEVELOPER.md:199` e o fragmento (linha 3) dizem que os valores só aparecem "em campos de prioridade, situação, tipo, categoria, nível e SLA", e o fragmento ainda diz "os outros campos mostram só tipos, preenchimento e formato das datas";
  - a especificação registra a exceção ("Nos campos personalizados, o rótulo conta como campo de opção"), mas os outros três textos, não.
- **O que a especificação afirma e o código não faz:**
  - "um campo deixa de ser de opção quando alguma palavra do caminho indica pessoa": não vale para o campo à parte dos personalizados nem para `customers` (achado novo 1);
  - "cada valor só aparece se estiver em pelo menos 3 chamados": não vale para o rótulo no caminho (achado novo 2).
- **Correção sugerida:** depois das correções dos achados 1 e 2, acrescentar ao cabeçalho, ao `DEVELOPER.md` e ao fragmento "e os rótulos dos campos personalizados".

### 6. Baixa: regras novas sem teste

Mutações que deixam a suíte verde:

- **F17:** `safeKey` sem a checagem de 8 dígitos. Nenhum teste usa chave que começa por letra e tem 8 dígitos ou mais (`a1234567890`, `b11988887777`, N13). As chaves do teste caem por `SAFE_KEY` antes;
- **F20 e F21:** o rótulo personalizado sem a cara de e-mail, telefone ou documento e sem o limite de 40 caracteres. Nenhum rótulo do teste chega perto disso. Junto com o achado novo 2, são as regras que protegem o caminho;
- **F28:** uma data num campo de opção passa a ser mostrada como valor. O teste "datas: conta e mostra só o formato, nunca o valor, nem em campo de opção" (`auvo.fields.test.ts:34-46`) usa `statusDate`, que não é campo de opção (`statusdate` não termina num termo). O nome promete o que o teste não confere;
- **F29:** `category`, `level`, `urgency`, `severity` e as formas em português podem sair da lista sem nenhum teste falhar. O título do teste fala de "nível", mas nenhum campo usa o termo;
- **SH4:** `runCommand` sem a saída 1. O teste novo cobre `reportCliError`, mas não o `runCommand` (nota 5);
- **F33 e F35** (controles): nenhum teste fixa os casos do achado novo 1, e a correção sugerida não quebra nenhum teste.

Observação: a mutação F1 (sem a checagem de pessoa) derruba só o teste de `:153-167`. O teste de E1, E2 e E4 (`:119-151`) passa sem ela, porque nenhum daqueles campos termina num termo de opção. É a lista de permissão que faz o trabalho ali, o que está certo.

**Testes sugeridos:**
- uma chave `a1234567890` virando `<chave>`;
- um rótulo personalizado com `@`, com 8 dígitos e com 41 caracteres, sem campo à parte;
- `status: '2026-11-03'` em 3 chamados: só o formato;
- um campo com cada termo da lista (`level`, `categoria`, `urgencia`, `severity`…), num teste de tabela;
- N2 e N11 (achado novo 1) e N3 e N4 (achado novo 2).

## Notas

### 1. O risco aceito: texto digitado num campo de opção, repetido em 3 chamados

- N1, N7 e N12 mostram "Aguardando MARIA SOUZA", "Ligar p/ Joana ramal 4021", "Sr. Carlos 3333-444", "Finalizado - cliente Joana ausente" e "Aguardando a síndica Joana", todos com `×3`.
- É o limite da regra escolhida, e a saída avisa na terceira linha. A cara do valor só pega `@` e 8 dígitos ou mais: um telefone de 7 dígitos ou um ramal passam.
- `statusDescription` e `situation.description` podem ser texto livre em alguns sistemas, e não só o nome da situação. Vale olhar esses dois com atenção na hora de colar.

### 2. Sync: sem regressão

- `listOperations` chama `pages(resource, { month })` (`auvo.gateway.ts:45-46`), sem `ticketDetails` nem `sample`. `operationFilter` só liga os detalhes com `ticketDetails === true`, e o único lugar que o passa é `sampleTickets`.
- A sync continua recusando a carga acima de 40 páginas: C4 e G3 derrubam testes.
- O filtro exato da sync está em `auvo.client.test.ts:145-153`, e o teste "a sync continua sem os detalhes dos chamados" passa pelo gateway (`auvo.service.test.ts:242-249`, com `toMatchObject`). C1 e C3 derrubam os dois; G2, o do gateway.

### 3. Quebra de linha num valor mostrado

- Um valor de opção (ou um rótulo personalizado) com quebra de linha parte a linha da tabela (N10). `cell()` só escapa `|`.
- Não é vazamento, porque o texto já passou pelas regras. Trocar `\r` e `\n` por espaço em `cell()` resolve.
- Um campo só com datas mostra "não mostrados" na coluna Valores (`firstResponseDate`, `interactions[].date`). É verdade, mas "só datas" seria mais claro.

### 4. O efeito dos `search*` no Auvo continua sem confirmação

- Não há documentação do Auvo no repositório, e a API real não pode ser chamada. O código supõe que `searchInteractions`, `searchStatusChanges` e `searchCustomFields` trazem `interactions`, `statusChanges` e `customFields` no chamado.
- Se o Auvo não trouxer, a saída simplesmente não terá essas linhas, e o mantenedor vai notar. Se trouxer com outras chaves, o achado novo 3 se aplica.
- O fake (`test/fakes/auvo.ts`) não muda a resposta pelo filtro, então os testes conferem só o filtro mandado.

### 5. `_shared.ts`

- `reportCliError` é a mesma lógica de antes, extraída. O teste novo (`_shared.test.ts`) cobre os seis ramos, e SH1, SH2 e SH3 o derrubam.
- O `process.exitCode = 1` de `runCommand` continua sem teste (SH4). É uma linha, e o relatório anterior conferiu a saída 1 pelo CLI.

## Conferido sem achado

- **Somente leitura:** o comando continua com `POST /v2/login` e `GET /v2/tickets` só (testes de unidade, do comando e de integração). O filtro novo não muda a rota nem o método.
- **Credencial e log:** o log do comando leva só `organizationId`, `period`, `pages` e `count`. Nenhuma credencial na saída nem nos erros (teste do comando e de integração).
- **`organizationsWith`:** o teste de integração novo grava um segredo de outro provedor e confere que ele não conta como Auvo (R1 o derruba).
- **Campo de opção bloqueado por pessoa:** `customerType`, `requester.status`, `userStatus`, `endereço.tipo`, `responsibleType` e `closedBy.type` ficam ocultos (`auvo.fields.test.ts:153-167`).
- **Rótulo genérico:** só vale com o pai **direto** de opção. `priority.history[].note` e `.description` e `statusChanges[].description` ficam ocultos (teste em `:182-194`; F3 e F4 o derrubam).
- **Datas:** só o formato, nunca o valor, também nos campos novos (`interactions[].date`, `statusChanges[].date`).
- **Interações e mudanças de situação** no formato provável (N6, N7): nenhum nome, mensagem, URL ou nome de arquivo aparece.
- **Chaves com 8 dígitos** (UUID, telefone) e com mais de 40 caracteres viram `<chave>` (N13).
- **TypeScript e estilo:** nada de `any`, `console.*`, `TODO` ou `eslint-disable` no diff.
- **Especificação e changelog:** nenhum RF ou RN novo; o fragmento tem o nome da branch, e o `SPEC.md` (versão e changelog) não muda.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ `pnpm --filter @zartic360/api typecheck` (`tsc --noEmit -p .`) sem erros.
- ✅ lint sem erros.
- ✅ testes: 74 arquivos, 857 passaram e 12 pulados.
- ✅ sem `console.log`, `any` ou `TODO` no diff.

**Segurança**
- N/A `config.access`: nenhuma rota nova ou alterada.
- N/A `organization_id`: nenhuma consulta nova. `organizationsWith` já existia e lista todos os tenants de propósito (nota 8 anterior, agora na especificação).
- ⚠️ nenhum segredo em resposta, log, auditoria ou URL; mas a saída pode mostrar nomes de clientes nos casos do achado novo 1, e é ela que vai para um serviço de terceiros.
- ✅ entradas do CLI validadas (sem mudança nesta correção).

**Banco**
- N/A migration, nomes e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: nenhuma rota mudou.
- ⚠️ especificação atualizada, com o fragmento, mas com as duas afirmações do achado novo 5.
- N/A ADR: nenhuma decisão arquitetural mudou.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

**Operação**
- N/A auditoria: o comando não grava nada, de propósito.
- N/A logs e métricas: nenhuma integração nova; o filtro da amostra só muda campos do `paramFilter`.
- N/A cache: nenhum.

## Fora da revisão

- **API real do Auvo:** não chamada. O formato dos chamados, das interações, das mudanças de situação e dos campos personalizados é hipótese em todos os experimentos (nota 4).
- **CLI contra um banco com credencial:** não rodado, por regra desta revisão.
- **Alterações locais do mantenedor:** `apps/web/public/legacy/core.js`, `apps/web/public/questionarios/financeiro.html`, `apps/web/public/questionarios/index.html` e `apps/web/vite.config.ts`. Não são da branch e não foram tocadas nem revisadas.
- **CI no GitHub:** não rodada.

**Recomendação:**
- **Os achados anteriores estão corrigidos**, e o alto, que era o centro da revisão anterior, está fechado com teste.
- **Achado novo 1:** vale corrigir antes de rodar o comando em produção. São três mudanças pequenas em `auvo.fields.ts` (pai personalizado por palavra, caminho conferido em `customField`, plural nas palavras de pessoa), mais os testes N2 e N11.
- **Achados novos 2, 4 e 5:** pequenos, cabem no mesmo commit.
- **Achado novo 3:** decidir antes da rodada em produção se vale mostrar booleanos e o tipo de autor da interação. Sem isso, o primeiro atendimento pode exigir uma segunda rodada.
- **Na hora de colar:** conferir cada valor, em especial `statusDescription`, `situation.description` e os rótulos dos campos personalizados.
