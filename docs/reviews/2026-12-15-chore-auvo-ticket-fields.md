# Revisão independente: branch `chore/auvo-ticket-fields` (decisão D3, comando `auvo:ticket-fields`)

**Commit revisado:** HEAD `fd13466`. Intervalo `origin/Developer...HEAD`, com dois commits sobre a base `207a7e3` (merge do PR #28):
- `1790b75`: comando somente leitura que mostra a estrutura dos chamados do Auvo, com testes;
- `fd13466`: documentação (`DEVELOPER.md`, `docs/spec/auvo-atendimentos.md`, fragmento do changelog).

Diff `git diff origin/Developer...HEAD`: 17 arquivos, +748 −6. Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3). Referências: `AGENTS.md`, `docs/spec/auvo-atendimentos.md`, `DEVELOPER.md`.

**Resultado:** um achado alto, dois médios e quatro baixos. A branch entrega o que a D3 pede como passo 1:
- **Comando:** `auvo:ticket-fields -- --period AAAA-MM [--pages 1..40, padrão 3] [--org <uuid>]`, com o corpo testável em `src/cli/auvo/ticket-fields.ts` e a entrada em `src/cli/auvo-ticket-fields.ts`. O build gera `dist/cli/auvo-ticket-fields.js`, o caminho do comando no servidor.
- **Somente leitura:** só `POST /v2/login` e `GET /v2/tickets`. Nada é gravado nem auditado, e a credencial não aparece na saída, no log nem nas mensagens de erro. Os testes de unidade e de integração conferem isso.
- **Organização:** a escolha é automática só com uma organização configurada; com mais de uma, `--org` é obrigatório. Uma organização sem credencial não usa a de outra.
- **Sync sem regressão:** a opção `sample` só vale em `sampleTickets`. `listOperations` continua recusando a carga acima de 40 páginas, e as mutações C1 e G2 provam que os testes pegam a troca.
- **`_shared.ts`:** o `UPSTREAM_ERROR` agora chega ao operador como a mensagem PT-BR do Auvo, e a causa vai para o log. Entre os comandos, só o Auvo lança esse código.

O ponto central da revisão era saber se a saída pode vazar dado pessoal ou texto livre. **Pode.** A ocultação funciona por lista de nomes de campos e por regras de cara do valor, e os experimentos acharam entradas plausíveis que passam por elas:
1. **Alta:** um valor que aparece **uma única vez** é impresso. Basta o campo estar preenchido em um só chamado, ou os outros valores do campo se repetirem (experimentos E3, E3b e E9: "Casa 4, falar com JOANA", "Aguardando MARIA SOUZA", "Torre 2, apto 51"). A regra documentada é "os valores se repetem", mas o código confere a quantidade de valores diferentes no campo, não a repetição de cada valor, e ainda aceita 1 valor diferente com 1 chamado (`Math.max(1, …)`).
2. **Média:** nomes de pessoa passam em dois formatos. Um é qualquer campo sob um caminho que lembre lista de opções (`status.changedBy`, `statusChangedBy`, `team.leader`, `teamMember`, E1). O outro é nome fora do formato "Nome Sobrenome" em campo de nome neutro (`MARIA SOUZA`, `maria souza`, `Maria`, `Maria S.`, `Ana-Clara Souza`, E2). Texto livre repetido em campo com nome fora da lista também passa (`subject`, `assunto`, `motivo`, `tasks[].orientation`, E4).
3. **Média:** a amostra usa o filtro da sync, com `searchInteractions`, `searchStatusChanges`, `searchCustomFields` e `searchModifications` em `false`. Interações e mudanças de situação são os lugares mais prováveis do primeiro atendimento e do encerramento, e os rótulos dos campos personalizados ficam ocultos mesmo quando vêm (E10). O comando pode sair sem resposta para a D3.
4. **Baixa:** falsos ocultos. `state`, `fase` e `estado` não estão na lista de opções, e uma situação de várias palavras com iniciais maiúsculas fica oculta como nome próprio. Trechos de nome casam por engano: `criticidade` contém "cidade", `firstResponse*` contém "respons" e `exceptionKind` contém "cep". Um único valor longo esconde o campo inteiro (E10 e E11).
5. **Baixa:** as chaves dos objetos são impressas como vêm, sem passar pelas regras. Com chave que é dado, o dado vai para a coluna "Campo", e o total sai errado quando a chave tem ponto (E5).
6. **Baixa:** o cabeçalho da saída, o `DEVELOPER.md`, a especificação e o fragmento do changelog prometem mais do que o código faz: "nenhum texto livre, nome, e-mail, telefone ou documento é impresso".
7. **Baixa:** proteções sem teste. As mutações F3, F13, F14, F16, F19, F21, R1 e SH1 deixam a suíte verde.

Há também cinco notas (8 a 12). A 11 é para o mantenedor: na saída, a linha de log em JSON vem antes da tabela, e em produção a saída do contêiner também fica no journal por 30 dias.

**Comandos rodados**

Na pasta do repositório, em `fd13466`, com as quatro alterações locais do mantenedor presentes (só em `apps/web`, fora do que esta branch toca). Os experimentos rodaram por scripts na pasta temporária da sessão, fora do repositório: `exp.ts` chama `describeFields` e `formatFieldReport`, e `shared.ts` chama o `runCommand` do `_shared.ts`, ambos pelo caminho absoluto. O build foi gerado na mesma pasta. As mutações foram aplicadas no próprio repositório por um script que troca um trecho exato, roda o Vitest e regrava o arquivo original byte a byte, conferindo o SHA-256. Nenhum comando chamou o Auvo real. O CLI só rodou com o banco inalcançável.

| Comando | Resultado |
|---|---|
| `pnpm exec tsc --noEmit -p .` (em `apps/api`) | ok |
| `pnpm exec eslint src test` (em `apps/api`) | ok, sem saída |
| `pnpm exec vitest run src/cli/auvo src/modules/integrations/auvo src/modules/operations test/integration/auvo.test.ts` | ok: 9 arquivos, 134 testes |
| `pnpm --filter @zartic360/api test` (na raiz) | ok: 73 arquivos, 845 testes e 12 pulados |
| `pnpm exec tsc -p tsconfig.build.json --outDir <pasta temporária>` | ok. Gera `cli/auvo-ticket-fields.js` e `cli/auvo/ticket-fields.js`, sem os `.test`. Bate com `node dist/cli/auvo-ticket-fields.js` do `DEVELOPER.md` |
| CLI com `DATABASE_URL` apontando para `127.0.0.1:1`: `--period 2026-13`, `--pages 0`, `--org nao-uuid` | "Erro: Informe a competência no formato AAAA-MM. Uso: …", "Erro: --pages vai de 1 a 40. Uso: …" e "Erro: --org precisa ser o UUID da organização. Uso: …", todos com saída 1 |
| O mesmo, com `--apiToken=segredo-ficticio-123` | "Erro: Unknown option '--apiToken'. Uso: …". O valor não é repetido na mensagem |
| O mesmo, com `--period 2026-11` (com e sem `--` e `--org`) | "Erro: não foi possível conectar ao banco. Confira DATABASE_URL…", saída 1 |
| Experimento S1 (`shared.ts`): `runCommand` com `out`, `log.info` e um `AuvoError` (`tickets`, HTTP 500, página 2) | stderr: "Erro: O Auvo recusou a consulta de chamados (HTTP 500)." stdout: a linha da tabela, depois o log `auvo_ticket_fields_read` em JSON (com `organizationId`) e o `cli_dependency_unavailable` com `err.details` e `err.diagnostic` (`resource`, `upstreamStatus`, `page`). Nenhuma credencial (nota 11) |
| Experimento S2: o mesmo com o erro de login (HTTP 404) | stderr: "Erro: O Auvo não reconheceu as credenciais. Confira a API Key e o API Token em Menu > Integração." |
| `git status --short` depois de cada rodada de mutações e no fim | só as quatro alterações locais do mantenedor; `git diff --stat -- apps/api` vazio |

**Experimentos de vazamento** (`exp.ts`, saída de `formatFieldReport`). As entradas imitam chamados reais, mas os nomes de campos são hipóteses: não há documentação do Auvo no repositório, e a página pública da API devolveu 403.

| Exp. | Entrada | Saída (linhas relevantes) |
|---|---|---|
| E1 | 12 chamados. `status: { id, description, changedBy: "Maria Souza" \| "Carlos Lima" }`, `statusChangedBy` igual, `team: { id: 3, name: "Suporte", leader: "Ana Paula Souza" }`, `teamMember: "João Pereira" ×8 \| "Bruna Alves" ×4`, `priorityUpdatedBy: "Ricardo Gomes"` | `\| status.changedBy \| … \| "Carlos Lima" ×6 · "Maria Souza" ×6 \|`, `\| statusChangedBy \| … \| "Carlos Lima" ×6 · "Maria Souza" ×6 \|`, `\| team.leader \| … \| "Ana Paula Souza" ×12 \|`, `\| teamMember \| … \| "João Pereira" ×8 · "Bruna Alves" ×4 \|` e `\| priorityUpdatedBy \| … \| "Ricardo Gomes" ×12 \|`. **Vazam os 6 nomes** |
| E2 | 12 chamados. `closedBy: "MARIA SOUZA" \| "CARLOS LIMA"`, `finishedBy: "maria souza" \| "carlos lima"`, `attendedBy: "Maria" \| "Carlos"`, `resolvedBy: "Maria S." \| "C. Lima"` e `lastModifiedBy: "Ana-Clara Souza" \| "Pedro D'Ávila"` | Todos aparecem: `\| closedBy \| … \| "CARLOS LIMA" ×6 · "MARIA SOUZA" ×6 \|` e os demais. **Vazam os 10 nomes** |
| E3 | 3 chamados; só o terceiro tem `complemento: "Apto 12 Bloco B"`, `referencia: "Casa amarela da esquina"`, `vehicle: "ABC1D23"`, `attendedBy: "Joana"` e `closedBy: "MARIA SOUZA"` | `\| complemento \| string \| 1/3 \| - \| "Apto 12 Bloco B" ×1 \|`, `\| referencia \| … \| "Casa amarela da esquina" ×1 \|`, `"ABC1D23" ×1`, `"Joana" ×1` e `"MARIA SOUZA" ×1`. **Valores únicos aparecem** |
| E3b | 1 chamado (competência fraca com `--pages 1`): `subject: "Portão travado no bloco C"`, `local: "Torre 2, apto 51"`, `closedBy: "JOANA LIMA"` e `solicitacao: "Trocar a fechadura da casa 4"` | Os quatro valores aparecem com `×1` |
| E9 | 30 chamados. `local`: "Portaria" ×14, "Garagem" ×15 e "Casa 4, falar com JOANA" ×1; `status`: "Aberto" ×20, "Fechado" ×9 e "Aguardando MARIA SOUZA" ×1; `type`: "Corretiva" ×29 e "Outro: portão da casa 12" ×1 | `\| local \| … \| "Garagem" ×15 · "Portaria" ×14 · "Casa 4, falar com JOANA" ×1 \|`, `\| status \| … \| "Aberto" ×20 · "Fechado" ×9 · "Aguardando MARIA SOUZA" ×1 \|` e `\| type \| … \| "Corretiva" ×29 · "Outro: portão da casa 12" ×1 \|`. **O valor raro aparece junto dos repetidos** |
| E4 | 8 chamados. `subject` com dois valores; `assunto: "Falar com a síndica Joana" \| "Procurar o Sr. Carlos"`; `tasks[].orientation: "Ligar para Joana antes" \| "Chave com o Sr. Carlos"`; `motivo: "Inadimplência do morador" \| "Reclamação do vizinho"` | Todos aparecem, ×4 cada. **Vaza texto livre com nome embutido** |
| E5 | 4 chamados com `answers: { "Maria Souza": "Sim", "joana@cliente.invalid": "Não", "Qual o telefone do síndico? (11) 98888-7777": "x" }` | Na coluna Campo: `answers.Maria Souza` (com `"Sim" ×4`), `answers.joana@cliente.invalid` com **`4/0`** e `answers.Qual o telefone do síndico? (11) 98888-7777`. **A chave vaza** |
| E6 | 10 chamados com `lat: -23.5505 \| -22.9068` e `lng` (4 casas decimais) | `\| lat \| number \| 10/10 \| - \| "-22.9068" ×5 · "-23.5505" ×5 \|`. A string `coords` com os dois números fica oculta (8 dígitos) |
| E7 (controle) | 10 chamados com `requester.{name,email,phone}`, `customerName`, `responsableUserName`, `description`, `userId` e campos neutros com "Maria Souza", telefones de 8 e 11 dígitos, CPF, CNPJ, e-mail e CEP | Tudo oculto: dado pessoal pelo nome, texto livre, identificador ou cara do valor. **Nada vaza** |
| E8 | 10 chamados com `ramal: "4021" \| "4022"`, `rg`, `apto: "101" \| "202"` e `placa: "ABC1D23" \| "XYZ9K88"` | `ramal`, `apto` e `placa` aparecem; `rg` fica oculto pelo nome |
| E10 | 6 chamados com `state: "Em Atendimento" \| "Aguardando Cliente" \| "Finalizado"`, `fase: "Em Andamento" \| "Concluído"`, `situacao` com um valor de 46 caracteres e os outros "Aberto", `priority` com 4 valores, `customFields: [{ id: 9, description: "Prioridade", value: "Alta" \| "Baixa" }]` e `criticidade: { description: "Alta" \| "Baixa" }` | `state` e `fase`: "valores com cara de dado pessoal"; `situacao`: "valores longos"; `priority`: "muitos valores diferentes" (4 > 6/2); `customFields[].description` e `.value`: "o nome indica texto livre"; `criticidade.description`: "o nome indica dado pessoal". **Nada da prioridade ou da situação aparece** |
| E11 | 10 chamados com `firstResponseDate` (metade nula), `firstResponseSla: "No prazo" \| "Atrasado"`, `criticidade: "Alta" \| "Baixa"` e `exceptionKind` | Todos ficam "o nome indica dado pessoal". `firstResponseDate` ainda mostra `5/10` e o formato `9999-99-99T99:99:99`, o que basta para a D3 |

**Mutações** (Vitest de `src/modules/integrations/auvo` e `src/cli/auvo` nas `F*`; dos dois mais `src/modules/operations` e `test/integration/auvo.test.ts` nas demais)

| Mutação | Resultado |
|---|---|
| F1: `auvo.fields.ts:83`, sem a checagem de dado pessoal no caminho | 2 testes falham |
| F2: `:83`, dado pessoal só no último trecho do caminho | 1 teste falha |
| F3: `:84`, lista de opções em qualquer trecho do caminho (`segments.some`) | **verde** (achado 7) |
| F4: `:84`, lista de opções só no próprio campo | 1 teste falha |
| F5: `:85`, sem a checagem de texto livre | 1 teste falha |
| F6: `:86`, sem a checagem de identificador | 1 teste falha |
| F7: `:87`, sem ocultar datas | 1 teste falha |
| F8: `:88`, sem a cara de e-mail, telefone ou documento | 1 teste falha |
| F9: `:88`, sem a cara de nome próprio | 1 teste falha |
| F10: `:88`, cara de nome próprio também nas listas de opções | 1 teste falha |
| F11: `:89`, sem o limite de 40 caracteres | 1 teste falha |
| F12: `:90`, sem a regra de repetição | 2 testes falham |
| F13: `:90`, `Math.floor(acc.present / 2)` sem o `Math.max(1, …)` (valor único passa a ficar oculto) | **verde**: nenhum teste fixa o caso de um valor só, nem num sentido nem no outro (achados 1 e 7) |
| F14: `:18`, `MAX_SHOWN_VALUES` 20 → 200 | **verde** (achado 7) |
| F15: `:19`, `MAX_VALUE_LENGTH` 40 → 400 | 1 teste falha |
| F16: `:36`, dado pessoal só com 11 dígitos ou mais (era 8) | **verde**: telefone de 8 a 10 dígitos sem teste (achado 7) |
| F17: `:36`, sem a checagem de `@` | 1 teste falha |
| F18: `:75`, nomes sem passar para minúsculas | 2 testes falham |
| F19: `:74`, nomes sem tirar acentos | **verde** (achado 7) |
| F20: `:35`, data `DD/MM/AAAA` não reconhecida | 1 teste falha |
| F21: `:34`, nome próprio só com três palavras ou mais | **verde**: os testes sempre misturam um nome de três palavras com outros (achado 7) |
| F22: `:174`, sem escapar `\|` | 1 teste falha |
| C1: `auvo.client.ts:237`, toda leitura vira amostra (a sync para de recusar o volume) | 2 testes falham (`auvo.client.test.ts` e `auvo.service.test.ts`) |
| C2: `:237`, a amostra também recusa no limite | 4 testes falham |
| G1: `auvo.gateway.ts:44-45`, amostra sem `sample: true` | 4 testes falham |
| G2: `auvo.gateway.ts:42-43`, `listOperations` com `sample: true` | 1 teste falha ("a sync continua recusando…") |
| G3: `:44-45`, amostra sem `maxPages` (40 páginas) | 4 testes falham |
| G4: `:44-45`, amostra lê `tasks` em vez de `tickets` | 6 testes falham |
| S1: `auvo.service.ts:122`, organizações de outro provedor | 5 testes falham |
| R1: `auvo.repository.ts:45`, `organizationsWith` sem filtrar o provedor | **verde** (achado 7) |
| T1: `ticket-fields.ts:34`, escolha automática com duas organizações | 2 testes falham |
| T2: `:27`, `--org` sem validar o UUID | 1 teste falha |
| T3: `:22`, competência só no formato `9999-99` | 1 teste falha |
| T4: `:8`, padrão de 40 páginas | 2 testes falham |
| T5: `:40`, log com o primeiro chamado | 3 testes falham |
| T6: `:25`, `--pages` sem a expressão de dígitos (`1e1`, `2.5`) | 2 testes falham |
| SH1: `_shared.ts:89`, `UPSTREAM_ERROR` volta a cair em "Erro inesperado" | **verde** (achado 7) |

Cada mutação foi restaurada pelo próprio script, que confere o SHA-256 do arquivo regravado; nenhuma falhou na restauração. Os arquivos têm fim de linha CRLF, e uma primeira rodada de oito mutações não achou o trecho e não alterou nada; elas foram repetidas com o fim de linha certo. No fim, `git status` mostra só as quatro alterações locais do mantenedor, que esta revisão não tocou nem revisou, e este relatório.

## Achados

### 1. Alta: um valor que aparece uma única vez é impresso

- **Onde:**
  - `apps/api/src/modules/integrations/auvo/auvo.fields.ts:90`: `acc.values.size > Math.max(1, Math.floor(acc.present / 2))`;
  - o comentário de `:12-13` diz "há até 20 valores diferentes…" e "os valores se repetem: no máximo um valor diferente para cada dois itens";
  - a especificação (`docs/spec/auvo-atendimentos.md:77`) diz "até 20 valores diferentes, de até 40 caracteres, **que se repetem**".
- **Defeito:**
  - a regra olha a quantidade de valores diferentes no campo, não quantas vezes cada valor aparece. Com 30 chamados, um campo pode ter até 15 valores diferentes, e qualquer um deles pode ter aparecido uma vez só;
  - o `Math.max(1, …)` aceita 1 valor diferente com 1 chamado preenchido. Um campo preenchido num só chamado da amostra mostra o valor dele;
  - a repetição é a defesa principal contra texto livre em campo de nome neutro, e é ela que falha. No E9, "Casa 4, falar com JOANA" ×1 sai ao lado de "Portaria" ×14, e "Aguardando MARIA SOUZA" ×1 ao lado de "Aberto" ×20. No E3 e no E3b, endereço, placa, nome e o pedido do cliente saem com `×1`.
- **Cenário:**
  - um campo de opções em que alguém digitou texto uma vez, um campo opcional preenchido em um chamado da amostra, ou uma competência com poucos chamados;
  - o mantenedor roda o comando no servidor e cola a saída numa conversa com um assistente de IA, isto é, dado pessoal de cliente vai para um serviço de terceiros (LGPD);
  - a segunda linha da saída afirma "nenhum texto livre, nome, e-mail, telefone ou documento é impresso", o que convida a colar sem conferir valor por valor.
- **Por que alta:** a falha é determinística, não depende do nome de nenhum campo, e o destino da saída é externo. É o centro do que a branch promete.
- **Correção sugerida:**
  - exigir repetição **por valor**: mostrar só valores que aparecem em pelo menos 3 chamados, num campo preenchido em pelo menos 5, e contar o resto numa linha como "+N valores raros (ocultos)";
  - remover o `Math.max(1, …)`;
  - testes com os casos E3, E3b e E9 (o valor raro não aparece, e o resto do campo continua aparecendo).

### 2. Média: nomes de pessoa e texto livre passam pelas listas de nomes de campos

- **Onde:** `auvo.fields.ts:23-36` (listas e expressões) e `:84-88` (`choice`, texto livre e cara de nome próprio).
- **Defeito:**
  - **Caminho de lista de opções:** `choice` vale quando o campo **ou o pai** casa com `CHOICE_NAME` em qualquer posição do nome, e aí a cara de nome próprio deixa de ser conferida (`:88`). No E1, `status.changedBy`, `statusChangedBy`, `team.leader`, `teamMember` e `priorityUpdatedBy` mostram os nomes das pessoas. Se a amostra passar a trazer as mudanças de situação (achado 3), `statusChanges[].changedBy` cai no mesmo caso.
  - **Nome fora do formato "Nome Sobrenome":** `PROPER_NAME` (`:34`) só reconhece duas ou mais palavras com inicial maiúscula e o resto minúsculo. No E2 passam `MARIA SOUZA` (maiúsculas, comuns em cadastros brasileiros), `maria souza`, só o primeiro nome (`Maria`), `Maria S.`, `C. Lima`, `Ana-Clara Souza` e `Pedro D'Ávila`, em campos de nome neutro como `closedBy`, `finishedBy`, `attendedBy`, `resolvedBy` e `lastModifiedBy`. A lista de `PERSONAL_NAME` tem `createdby`, mas não outros `*By`.
  - **Texto livre com nome fora da lista:** `FREE_TEXT_NAME` não tem `subject`, `assunto`, `summary`, `resumo`, `motivo`, `reason`, `problema`, `solucao`, `orientation` ou `pendency`. `orientation` é o texto livre da tarefa no Auvo (vira o título da OS, `docs/spec/auvo-atendimentos.md:70`), e `tasks[]` vem com `searchTasks: true`; se os elementos trouxerem a tarefa inteira, `tasks[].orientation` entra na tabela. No E4, textos repetidos com nome embutido aparecem ("Falar com a síndica Joana", "Chave com o Sr. Carlos").
  - **Outros valores curtos:** coordenadas com até 7 dígitos (`lat: -23.5505`, E6), ramal e placa (E8) aparecem quando repetidos.
- **Cenário:** são nomes de campo plausíveis num sistema de chamados, e a equipe é pequena, então os nomes de atendentes se repetem e passam a regra de repetição. O comando existe justamente para encontrar campos que ninguém conhece ainda, então a lista de nomes vai encontrar nomes que não previu.
- **Por que média, e não alta:** depende de os chamados do AuvoDesk terem campos com esses nomes, o que não dá para confirmar sem a API real. Os campos conhecidos (`responsableUserName`, `userToName`, `customerDescription`, `requester*`) ficam ocultos (E7).
- **Correção sugerida** (junto com a do achado 1):
  - trocar a lista negra por uma lista de permissão: valores só aparecem quando **o próprio campo** termina num termo de opção, opcionalmente seguido de `Id`, `Name`, `Description` ou `Code`. Um exemplo, sobre o nome normalizado e com termos inteiros (sem `\w*`, que deixaria `priorityupdatedby` casar): `(priority|prioridade|status|situacao|state|estado|fase|phase|stage|etapa|type|tipo|category|categoria|level|nivel|urgency|urgencia|severity|criticidade|sla)(id|name|nome|description|descricao|code)?$`. Também quando o campo é um rótulo genérico (`id`, `name`, `description`, `title`, `label`, `value`) cujo **pai direto** termina num desses termos;
  - assim, `priority.description`, `ticketStatusDescription` e `priorityId` continuam aparecendo, e `statusChangedBy`, `teamMember`, `team.leader` e `status.changedBy` passam a mostrar só a estrutura;
  - nos demais campos, mostrar só tipos, preenchimento e datas, com "(valores não mostrados)". Para a D3 isso basta: os valores que importam são os de prioridade e situação;
  - manter, por cima, as checagens de caminho pessoal e de cara do valor;
  - testes com E1, E2 e E4 (os nomes e textos não aparecem) e com `status.description` e `priorityId` (aparecem).

### 3. Média: a amostra pode não trazer onde estão o primeiro atendimento e o encerramento

- **Onde:**
  - `auvo.gateway.ts:44-45` usa `pages('tickets', { month, … })`, que monta o filtro com `operationFilter` (`auvo.client.ts:117-134`);
  - o filtro de chamados manda `searchTasks: true` e `searchInteractions`, `searchModifications`, `searchCustomFields` e `searchStatusChanges` em `false` (`auvo.client.ts:127-131`). É o filtro da sync, portado da versão Sites.
- **Defeito:**
  - a versão Sites só recebe `tasks[]` porque manda `searchTasks: true`. Pela mesma lógica, as interações, as mudanças de situação, as modificações e os campos personalizados provavelmente **não vêm** na resposta. Não foi possível confirmar, porque a documentação pública do Auvo devolveu 403 e a API real não pode ser chamada;
  - num sistema de chamados, o primeiro atendimento costuma ser a primeira interação, e o encerramento, a mudança para a situação final. Os dois ficariam fora da amostra;
  - se os campos personalizados vierem, os rótulos (`customFields[].description`) e os valores (`customFields[].value`) ficam ocultos como texto livre (E10). Uma prioridade num campo personalizado "Prioridade" não apareceria.
- **Cenário:** o mantenedor roda o comando no servidor, a tabela mostra só campos de topo, e a conclusão é "não há campo de primeiro atendimento", ou um mapeamento pela data errada. Para corrigir, é preciso outra branch, outro deploy e outra rodada em produção.
- **Correção sugerida:**
  - na amostra, e só nela, mandar `searchInteractions`, `searchStatusChanges` e `searchCustomFields` em `true`. Por exemplo, um parâmetro de `operationFilter` usado só por `sampleTickets`, com um teste de que a sync continua com o filtro atual. A RN-22 não muda, porque continua sendo `GET /v2/tickets`;
  - fazer isso **junto** com as correções dos achados 1 e 2, porque as interações trazem mensagens e nomes de usuários;
  - para os campos personalizados, agrupar por rótulo: o rótulo é configuração da empresa e pode aparecer quando se repete. Os valores de cada rótulo seguem as mesmas regras de lista de opções;
  - confirmar na documentação do Auvo o efeito de cada `search*` antes de rodar em produção.

### 4. Baixa: falsos ocultos escondem prioridade e situação

- **Onde:** `auvo.fields.ts:24` (trechos de `PERSONAL_NAME`), `:30` (`CHOICE_NAME`), `:88-90`.
- **Casos** (E10 e E11):
  - `state`, `estado` e `fase` não estão em `CHOICE_NAME`. "Em Atendimento" ou "Aguardando Cliente" ficam ocultos como nome próprio;
  - os trechos casam em qualquer posição: `criticidade` contém "cidade", `firstResponseSla` contém "respons" e `exceptionKind` contém "cep". Ficam ocultos como dado pessoal. As datas de `firstResponseDate` continuam com contagem e formato, o que basta para a D3;
  - um único valor com mais de 40 caracteres esconde o campo inteiro: `situacao` com "Aguardando retorno do cliente para agendamento";
  - amostra pequena: `priority` com 4 níveis em 6 chamados fica "muitos valores diferentes".
- **Correção sugerida:**
  - a lista de permissão do achado 2 já resolve os nomes de situação;
  - casar os termos pessoais por palavra do camelCase (`first`, `response`, `sla`), não por trecho;
  - descartar só o valor longo e mostrar os curtos, com "+N valores longos (ocultos)";
  - no resumo, dizer quando a amostra é pequena demais para mostrar os valores de um campo de opções.

### 5. Baixa: as chaves dos objetos são impressas como vêm

- **Onde:** `auvo.fields.ts:110` (`record(\`${prefix}${key}\`, …)`), `:152` (o total procura o pai por `lastIndexOf('.')`) e `:185` (`cell(f.path)`).
- **Defeito:**
  - nenhuma regra olha a chave. Num objeto com chaves que são dados (mapa por nome, e-mail ou pergunta), o dado vai para a coluna "Campo". No E5: `answers.Maria Souza`, `answers.joana@cliente.invalid` e `answers.Qual o telefone do síndico? (11) 98888-7777`;
  - quando a chave tem ponto, o total sai errado: `answers.joana@cliente.invalid` mostra `4/0`;
  - também não há limite de linhas, e um mapa por ID geraria uma linha por chave.
- **Cenário:** improvável nos chamados do Auvo, que usam listas de objetos, mas é o tipo de estrutura que o comando existe para descobrir.
- **Correção sugerida:** aplicar às chaves as mesmas checagens de cara do valor (`@`, dígitos, nome próprio, tamanho) e trocar a chave suspeita por `<chave>`; limitar as chaves de um mesmo objeto, por exemplo a 50, com "+N chaves"; calcular o total pelo prefixo guardado, não pela posição do ponto.

### 6. Baixa: o cabeçalho e a documentação prometem mais do que o código faz

- **Onde:**
  - `auvo.fields.ts:177`: "Só a estrutura: nenhum texto livre, nome, e-mail, telefone ou documento é impresso. Confira antes de compartilhar.";
  - `DEVELOPER.md:199`: "Não imprime texto livre, nome, e-mail, telefone nem documento";
  - `docs/spec/auvo-atendimentos.md:77-78`: "valores só aparecem em campos que são lista curta de opções" e "nunca aparecem os valores … de identificadores";
  - `docs/changelog/unreleased/chore-auvo-ticket-fields.md:3`: "texto livre, dados pessoais e identificadores ficam ocultos".
- **Defeito:**
  - os achados 1, 2 e 5 mostram texto livre e nomes impressos;
  - a "lista curta de opções" é deduzida pela quantidade de valores, não pelo nome do campo, e qualquer campo de nome neutro pode mostrar valores;
  - identificadores e texto sob caminho de opções aparecem de propósito (`status.id`, `priorityId`, `priority.description`), e a especificação omite essa exceção.
- **Correção sugerida:** depois das correções, descrever a regra como ela ficar. No cabeçalho, trocar a garantia por um aviso: "Aparecem valores de campos de prioridade, situação e tipo que se repetem em N chamados. Confira cada valor antes de compartilhar."

### 7. Baixa: proteções sem teste

Mutações que deixam a suíte verde:
- **F3:** `choice` olhando todo o caminho, não só os dois últimos trechos. Com isso, o texto livre de `priority.history[].note` apareceria quando repetido;
- **F13:** nenhum teste fixa o caso de um valor só (achado 1);
- **F14:** o limite de 20 valores diferentes;
- **F16:** telefone de 8 a 10 dígitos (`3333-4444`, `(11) 3333-4444`). Os testes só usam valores de 11 dígitos;
- **F19:** a remoção dos acentos dos nomes (`endereço`, `responsável`, `situação`);
- **F21:** nome próprio de duas palavras sozinho no campo. Os testes sempre o misturam com um de três;
- **R1:** `organizationsWith` sem o filtro do provedor. A integração só grava `auvo`, e o teste do fake não exercita o Drizzle;
- **SH1:** o `UPSTREAM_ERROR` em `_shared.ts`. Nenhum teste cobre o `runCommand`.

**Testes sugeridos:** os experimentos E1 a E5 e E9 como regressão das correções; `extra` com `3333-4444` e com `"Ana Souza"` sozinho; um campo `endereço` (com acento) e outro `situação`; na integração, um segredo de outro provedor em `connection_secrets` antes de `organizationsWith('auvo')`; um teste do `runCommand` com um `AuvoError` que confira a mensagem no stderr e a saída 1.

## Notas

### 8. Somente leitura, credencial e isolamento: conferidos

- **Auvo:** os testes de unidade, do comando e de integração conferem que as chamadas são exatamente `POST /v2/login` e `GET /v2/tickets`. A allowlist do cliente (`auvo.client.ts:19`) continua valendo.
- **Banco:** a integração compara `connection_secrets` e `audit_log` antes e depois. O comando só chama `repo.find` e `organizationsWith`.
- **Credencial:** vai só no corpo do login. As mensagens de erro são textos fixos, e o log do comando leva só `organizationId`, `period`, `pages` e `count`; os testes conferem as duas coisas. Uma opção desconhecida com valor (`--apiToken=…`) não repete o valor na mensagem.
- **Organizações:** com mais de uma configurada, `--org` é obrigatório, e uma organização sem credencial recebe `422` sem chamar o Auvo. `organizationsWith` lista organizações de todos os tenants. Isso é aceitável num comando de operação sem principal, e o comentário em `auvo.repository.ts:14` restringe o uso, mas nem a especificação nem o `AGENTS.md` registram a exceção.

### 9. Sync: sem regressão

- `listOperations` não muda (`auvo.gateway.ts:42-43`), e o `sample` só entra em `sampleTickets`.
- As mutações C1 (toda leitura vira amostra) e G2 (`listOperations` com `sample`) derrubam testes, inclusive o novo "a sync continua recusando a carga que passa do limite de páginas".
- O limite de 40 páginas, a página repetida e a lista vazia antes do total continuam valendo também na amostra.

### 10. `_shared.ts`: a mudança não expõe detalhe indevido

- Nos comandos, só o Auvo lança `UPSTREAM_ERROR`. `Errors.upstream` aparece só em `operations.service.ts`, fora dos CLIs.
- As mensagens do `AuvoError` são textos fixos em PT-BR. Algumas trazem o HTTP do Auvo ("(HTTP 500)"), o que é útil ao operador e não é segredo.
- `details` não tem `fields`, então nada mais vai para o stderr. O `log.warn` leva `err.details` e `err.diagnostic` (`resource`, `upstreamStatus`, `page`) e a pilha (experimento S1).
- É o mesmo critério que a sync já usa (`sync.service.ts:48`).

### 11. A saída do comando tem mais do que a tabela

- O pino escreve no **stdout**. O log `auvo_ticket_fields_read`, uma linha JSON com o `organizationId`, sai antes da tabela, e em falha o `cli_dependency_unavailable` sai com a pilha (experimento S1). Não é segredo, mas é ruído na hora de colar.
- Em produção, a saída do contêiner vai para o journald (`deploy/compose.prod.yml`), que guarda 30 dias. A tabela, com os valores mostrados, fica no journal do servidor.
- **Sugestão:** escrever os logs do comando no stderr, ou orientar no `DEVELOPER.md` a colar só a tabela; e mencionar que a saída fica no journal.

### 12. Documentação e build

- O comando no servidor (`deploy/compose.sh --profile app run --rm api node dist/cli/auvo-ticket-fields.js --period AAAA-MM`) segue o mesmo padrão do `storage:migrate`. O build gera o arquivo nesse caminho, e o contêiner `read_only` não atrapalha, porque o comando não grava arquivo.
- O fragmento `docs/changelog/unreleased/chore-auvo-ticket-fields.md` tem o nome da branch com `-`. O `SPEC.md` (versão e changelog) não muda.
- Nenhum RF ou RN novo, nem dependência, variável de ambiente ou migration.
