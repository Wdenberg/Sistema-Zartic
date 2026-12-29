# Auvo e atendimentos

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/integrations/auvo` e `operations` (sincronização e atendimentos). **IDs:** RF-30 a RF-39 e RN-22 a RN-29.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-30 | Configurar credenciais Auvo (API Key + API Token): testa login e consulta de clientes **antes** de salvar | ✅ |
| RF-31 | Sincronizar por competência (`YYYY-MM`) e recurso (`tasks` ou `tickets`) de forma independente | ✅ |
| RF-32 | Registrar o estado de cada sincronização (`pending`, `running`, `succeeded`, `failed`) com contagem, HTTP de origem e mensagem | ✅ |
| RF-33 | Consultar a ficha técnica individual (`GET /v2/tasks/{id}`) de uma OS do cliente e anexá-la ao atendimento | ✅ |
| RF-34 | (v2) Sincronização em segundo plano via fila, sem o limite de 40 páginas | 📋 |
| RF-35 | Listar atendimentos por cliente e período com paginação, com busca pelo número, pelo responsável ou pelo cliente (D10) | ✅ |

## Regras de negócio

| ID | Regra |
|---|---|
| RN-22 | A integração Auvo é somente leitura. A única chamada não-GET é `POST /v2/login`. Apenas os caminhos `/v2/customers`, `/v2/tickets`, `/v2/tasks` e `/v2/tasks/{id}` são permitidos |
| RN-23 | O JWT do Auvo é renovado 2 min antes de expirar; em 401 renova e repete **uma** vez |
| RN-24 | Tarefas e chamados são sincronizados independentemente: a falha de um não bloqueia o outro |
| RN-25 | Sincronização pendente ou com falha **não** significa zero registros. Relatórios exibem a cobertura de cada mês |
| RN-26 | Sincronização é idempotente por (`kind`, `source`, `source_id`) e **preserva** revisões e fichas técnicas já salvas |
| RN-27 | Uma tarefa não é um chamado: o encerramento do chamado vem do próprio chamado, nunca de check-out ou `finished` da tarefa. O primeiro atendimento do chamado é o check-in mais cedo entre as OS ligadas a ele, a partir da abertura. Situação, prioridade ou data não reconhecida deixa o chamado "A conferir", sem dedução (decisão D3, 2026-12-23) |
| RN-28 | Credenciais Auvo são criptografadas (AES-256-GCM, AAD = organização + provedor) e nunca retornadas ao navegador |

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `POST /api/integrations/auvo/customers-preview` ✅ | `integrations:edit` ∧ `customers:edit` | Somente leitura no Auvo → 200 `{ customers: ImportCustomerItem[], count }` (RF-23) |
| `GET /api/integrations/auvo` ✅ | `integrations:view` | `{ configured, testedAt }` (nunca credenciais) |
| `PUT /api/integrations/auvo/credentials` ✅ | `integrations:edit` | `{ apiKey, apiToken }` → testa e salva → 200 `{ configured, testedAt }` (RF-30) |
| `POST /api/integrations/auvo/sync` ✅ | `integrations:edit` | `{ resource: "tasks"\|"tickets", period: "YYYY-MM" }` → 200 `SyncState` (síncrono) |
| `GET /api/integrations/auvo/sync-state` ✅ | `integrations:view` ∨ `records:view` | `?from=YYYY-MM&to=YYYY-MM` → `{ items: SyncState[] }` |
| `GET /api/operations` ✅ | `records:view` ∨ `reports:view` | `?customerId&from&to&kind&situation&q&limit&cursor` (`from`/`to` = `YYYY-MM-DD`; `q` até 120 caracteres) → `{ items: Operation[], nextCursor, total }` |
| `POST /api/operations/{id}/technical-detail` ✅ | `records:edit` ∨ `reports:edit` | Consulta `GET /v2/tasks/{id}` e grava a ficha → 200 `Operation` |

## Contratos e regras

**Regras da integração Auvo — credenciais e pré-visualização (B04):**
- **Cliente HTTP** (RN-22/23), portado da versão Sites:
  - caminho fora da allowlist é recusado antes de qualquer chamada de rede (erro de programação → `500`);
  - timeout de 15 s por chamada; `X-Request-Id` da requisição vai em toda chamada ao Auvo;
  - o JWT fica em memória do processo, por organização (ADR-009), e é descartado quando a credencial muda;
  - paginação de 100 itens por página (chamados: 10), até **40 páginas** por leitura. Página repetida, lista vazia antes do total informado ou volume acima do limite interrompem a leitura com `502`.
- **Credenciais (RF-30):**
  - `apiKey` e `apiToken` obrigatórios, aparados, até 2000 caracteres; campo ausente ou vazio → `400` "Preencha a API Key e o API Token.". Campo desconhecido → `400`;
  - o teste usa uma sessão nova (login + `GET /v2/customers?page=1&pageSize=1`), sem reaproveitar o JWT guardado. Falhou → `502`, e nada é gravado nem auditado;
  - passou → cifra com AAD `{organizationId}:auvo:v1` e grava em `connection_secrets` (substitui a anterior; última gravação vence). `testedAt` = momento do teste;
  - auditoria `auvo.credentials_configured`, `entityType = integration`, `entityId = auvo`, `after` = `{ testedAt, replaced }`. Nunca as credenciais nem o envelope cifrado.
- **Pré-visualização (RF-23):**
  - lê todas as páginas de `/v2/customers` e devolve itens no formato de `POST /api/customers/import` (`source: "auvo"`). O front importa em lotes de até 1000 (RN-20);
  - mapeamento: `id` → `sourceId`; `name` (ou `description`) → `name`; `cpfCnpj` → `document`; `manager` → `contact`; listas de `email` e `phoneNumber` juntadas com ", "; `active` ≠ `false` → ativo; `externalId` → `attributes.externalId`. Campos sem valor ficam de fora, menos `attributes`, que vai `{}` sem `externalId`, para a importação limpar o valor antigo;
  - textos do Auvo acima do limite do cadastro são **cortados** (como na versão Sites), para a importação aceitar o item;
  - cadastro sem ID ou nome, ou `sourceId` repetido → `502` com a mensagem da versão Sites. Nada é gravado.
- **Erros próprios:**
  - sem credencial configurada → `422` "Configure a API Key e o API Token para conectar o Auvo.";
  - credencial gravada que não abre (chave do cofre trocada, registro adulterado) → `503` "A configuração segura da conexão está indisponível.", com log `auvo_credentials_unseal_failed` sem conteúdo.
- **Limite:** `PUT .../credentials` e `POST .../customers-preview` aceitam 10 requisições por minuto por IP (cada uma chama o Auvo).

`SyncState` = `{ resource, period, status, count, upstreamStatus, errorMessage, startedAt, finishedAt, updatedAt }`.
`Operation` = `{ id, kind: "task"|"ticket", source, sourceId, sourcePeriod, customerId, customerSourceId, title, status, stage, scheduledAt, openedAt, firstAt, closedAt, slaDue, priority, owner, system, finished, linkedTaskIds, ticketId, needsMapping, technicalDetail, createdAt, updatedAt, customerName }`. `technicalDetail` = `{ collectedAt, report, answers: [{ question, answer }], times: [{ label, value }] }` ou `null`. `customerName` é o nome atual do cliente vinculado (`customerId`, lido do cadastro da mesma organização), ou `null` sem vínculo; vem na listagem e na resposta da ficha técnica. O `ReportOperation` dos [relatórios](relatorios.md) não tem o campo, porque o relatório já traz o cliente.
**Regras de sincronização e atendimentos (B05):**
- **Datas do Auvo:** o Auvo devolve datas sem fuso (`2026-10-03T08:00:00`). Elas são lidas como hora local de `AUVO_TIMEZONE` (padrão `America/Sao_Paulo`) e gravadas/respondidas em UTC. Data com fuso explícito é respeitada; data em outro formato fica `null`.
- **Normalização** (portada da versão Sites, mesma semântica):
  - tarefa: `taskID` → `sourceId`; `taskDate` → `scheduled_at`; `orientation` → `title`; `taskTypeDescription` → `system`; `finished`; `userToName` → `owner`;
  - chamado: `id` → `sourceId`; `title`/`description` → `title`; `taskIds` (campo do AuvoDesk) → `linkedTaskIds`, sem repetidos, com `tasks[].taskID` (versão Sites) como reserva; `statusDescription` → `status`, com `status` como reserva; `userResponsableName` (campo do AuvoDesk) → `owner`, com `responsableUserName` (nome da versão Sites) como reserva. A abertura (`creationDate`) também vai para `scheduled_at`, como **data de referência** para filtrar e ordenar; na resposta, `scheduledAt` do chamado é sempre `null`;
  - ambos: `creationDate` → `openedAt`; `status` até 60 caracteres (na tarefa, de `taskStatus`); `customerId` → `customerSourceId`; `ticketId` (0, que o Auvo manda na OS sem chamado, vira `null`). Sem ID → `502`;
  - **chamado, etapa e prazo (RN-27, D3)**, sem diferenciar maiúsculas nem acentos:
    - `statusType` → `stage`: "Abertura" = `open`, "Encerramento" = `closed`, "Cancelamento" = `cancelled`; outro valor = `null`;
    - `endDate` → `closed_at`, só com `stage = closed` e entre a abertura e agora (o AuvoDesk preenche `endDate` até em chamado aberto);
    - `priority` → `priority`. `sla_due` = abertura + prazo da RN-35: "Alta" = 4 horas de expediente; "Média" e "Baixa" = 48 horas corridas. Cancelado não tem prazo;
    - `needsMapping = false` com a abertura, a etapa e a prioridade reconhecidas e, se encerrado, o `closed_at`. Cancelado só precisa da abertura. Nos outros casos, `true` ("A conferir");
  - **primeiro atendimento** (`first_at`): recalculado para os chamados da organização na mesma transação da sincronização de tarefas, da de chamados e da ficha técnica, em qualquer ordem. OS ligada = `linkedTaskIds` do chamado ou `ticketId` da OS. O check-in é o `checkInDate` da última sincronização da OS (`payload.checkInAt`) ou, sem ele, o da ficha. Essas transações esperam uma pela outra (trava por organização), para uma não deixar de ver a outra;
  - o primeiro atendimento e o prazo automáticos valem só em Atendimentos. O relatório não os usa (RN-31).
  - Para conferir o mapeamento (decisão D3), o operador do servidor roda o CLI `auvo:ticket-fields` (`DEVELOPER.md` §5):
    - lê até `--pages` páginas (1 a 40, padrão 3) dos chamados de uma competência, com a credencial gravada da organização. Só `POST /v2/login` e `GET /v2/tickets` (RN-22). Nada é gravado nem auditado, como na pré-visualização de clientes;
    - só nessa leitura, o filtro pede também as interações, as mudanças de situação e os campos personalizados (`searchInteractions`, `searchStatusChanges`, `searchCustomFields`), onde devem estar o primeiro atendimento, o encerramento e a prioridade. A sync continua com o filtro da versão Sites;
    - imprime a estrutura de cada campo: os tipos, quantos itens o preenchem, quantos valores parecem data, com o formato (dígitos trocados por 9), e a contagem de `true` e `false`;
    - textos e números só aparecem em **campos de opção**, por lista de permissão: o nome termina num termo de prioridade, importância, impacto, situação, tipo, categoria, nível, urgência, criticidade ou SLA, no singular ou no plural, com ou sem `Id`/`Name`/`Description`/`Code` (`priority`, `ticketStatusDescription`, `priorityId`, `priorities[]`), ou é um rótulo genérico (`id`, `name`, `description`...) com pai direto desses (`priority.description`). Nomes com o termo no começo (`tipoAtendimento`, `statusChamado`) mostram só a estrutura;
    - uma palavra de pessoa ou dado pessoal no caminho, no singular ou no plural (`requester`, `customers`, `responsaveis`, `user`, `...By`, `member`, `recipient`...), tira o campo da lista. O tipo da pessoa é categoria e fica: a palavra de pessoa é aceita no próprio nome quando o termo de tipo é a última palavra, ou a penúltima antes de um sufixo de rótulo (`userType`, `authorTypeId`, `customerTypeDescription`), e no pai direto de um rótulo de nome ou código (`authorType.description`; `value` e `title`, que podem guardar o dado da pessoa, não contam);
    - num campo de opção, cada valor só aparece se estiver em pelo menos 3 chamados, tiver até 40 caracteres e não tiver cara de e-mail, telefone ou documento; no máximo 20 por campo. Os outros só entram na contagem de ocultos;
    - campos personalizados (lista com a palavra `custom` ou `personalizado` no nome, sem palavra de pessoa no caminho):
      - a chave de rótulo do item tem texto e o nome exato, ou com `custom`/`field` antes (`description`, `name`, `customFieldDescription`); a de valor também (`value`, `answer`, `customFieldValue`; `defaultValue` não conta);
      - a chave de rótulo é campo de opção quando o item tem uma só. Com duas ou mais, não se sabe qual guarda a resposta, e nenhuma mostra valores. Uma chave que num item guardou a resposta não volta a ser campo de opção;
      - o valor de um rótulo de opção ("Prioridade", "Tipo de chamado") vira um campo à parte, `customFields[].value «Prioridade»`, se o rótulo estiver em 3 chamados ou mais, com até 40 caracteres, sem palavra de pessoa nem cara de dado pessoal. Com duas chaves de rótulo no item, vale a primeira cujo texto tem termo de opção. Rótulo em menos chamados não cria o campo à parte nem os campos de dentro dele. `.`, `[` e `]` do rótulo viram espaço;
    - chaves de objeto que não parecem nome de campo (com espaço, `@`, começando por dígito, com 8 dígitos ou mais) aparecem como `<chave>`;
    - um objeto interno com mais de 30 chaves diferentes na amostra e mais do dobro da média de chaves por objeto (as chaves variam de um item para outro), ou com mais de 100 chaves, é um mapa por nome ou login: todas as chaves dele viram `<chave>`, e os campos de dentro não mostram valores. O chamado em si nunca é mapa, e um objeto de campos fixos, como a tarefa do Auvo, também não. Num objeto que não chega a mapa, uma chave de uma palavra que seja dado (`answers.Maria`) aparece como nome de campo;
    - a tabela lista no máximo 400 campos, os mais rasos primeiro, e conta os outros;
    - a saída avisa que um texto digitado num campo de opção aparece se estiver repetido, e que um nome ou login usado como chave num objeto pequeno aparece como campo: o operador confere cada valor e cada nome de campo antes de compartilhar, em especial descrições de situação (`statusDescription`) e de tipo de pessoa (`customerTypeDescription`);
    - sem principal, o comando lista as organizações com o Auvo configurado (só o provedor `auvo`) e, com mais de uma, exige `--org`. Nenhuma rota usa essa listagem.
- **Execução (RF-31/32):**
  - grava `running` (auditoria `auvo.sync_started`), lê até 40 páginas da competência e faz o upsert. Termina `succeeded` com `count` = registros lidos e `upstreamStatus = 200` (auditoria `auvo.sync_finished`, `after` = `{ resource, period, count, created, updated }`);
  - qualquer falha grava `failed` com `count = null`, o HTTP do Auvo (ou `null`) e a mensagem do erro, ou "Falha ao consultar ou salvar esta etapa. A sincronização precisa ser repetida." para erro inesperado (auditoria `auvo.sync_failed`, `after` = `{ resource, period, upstreamStatus, code }`). A resposta é o próprio erro (`502`, `422` sem credencial...);
  - RN-24: cada recurso tem seu estado. A falha de um não toca o estado nem os atendimentos do outro;
  - mesma organização, recurso e competência já `running` → `409`. Execução `running` iniciada há mais de 15 min é considerada abandonada e pode ser refeita;
  - competência fora de `20YY-MM` → `400` "Selecione uma competência válida."; recurso inválido → `400` "Atualize a página e escolha a competência para sincronizar os atendimentos.";
  - limite de 10 sincronizações por minuto por IP.
- **Upsert (RN-26):**
  - chave (`organization_id`, `kind`, `source`, `source_id`): tarefa e chamado com o mesmo número são registros distintos. O `id` não muda, então revisões (`record_reviews`) continuam ligadas;
  - cliente vinculado por `customers.source = 'auvo'` e `source_id` = `customerId` do Auvo, na mesma organização. Cliente ainda não importado → `customer_id = null` (o `customerSourceId` fica guardado e a próxima sync vincula);
  - `payload` é mesclado (chaves novas substituem as antigas), `source_period` passa a ser a última competência sincronizada, e `technical_detail` já gravado **nunca** é sobrescrito. Tarefa sem ficha recebe a que vier na listagem.
- **Listagem (RF-35):** ordem `(scheduled_at desc, id desc)`, sem data por último; `from`/`to` são dias inclusivos no fuso `AUVO_TIMEZONE` e filtram `scheduled_at`; `limit` 1–100 (padrão 50); cursor opaco; cursor adulterado ou `from` > `to` → `400`. `customerId` de outra organização devolve lista vazia. `total` = quantos atendimentos o filtro alcança em todas as páginas; vem só na primeira (com `cursor`, `null`), e a tela o mostra acima da lista.
- **Situação (D3):** `situation` = `open` (em aberto), `late` (em aberto, com o prazo vencido e sem primeiro atendimento) ou `closed` (encerrados). Só traz chamados; valor fora da lista → `400`. Encerrado sem visita e cancelado nunca contam como atrasados. Na tela, o filtro vai para a URL e some com o tipo "Visitas / tarefas".
- **Busca (D10, decidida pelo mantenedor em 2026-12-15):** `q` aparado, até 120 caracteres (acima → `400`; só espaços = sem busca), combinado com os outros filtros e com o cursor. Casa o atendimento cujo `source_id` é **igual** a `q` (o número da OS ou do chamado), ou cujo responsável (coluna `owner`) ou nome do cliente vinculado **contém** `q`, sem diferenciar maiúsculas nem acentos ("jose" acha "José"; `translate()` no SQL, sem extensão) e com `%`, `_` e `\` literais. O título fica de fora, e "Não informado" não casa (sem responsável, a coluna é `null`). A query string não vai para o log das requisições (`SPEC.md` §10); no front, a busca fica só na tela, fora da URL.
- **Ficha técnica (RF-33):**
  - só para tarefa com `sourceId` numérico: chamado → `422` "A ficha técnica só existe para OS (tarefas) do Auvo."; ID inválido → `422`. Atendimento de outra organização → `404`;
  - ficha cujo `taskID` ou `customerId` não confere com o atendimento → `502` "A ficha retornada não corresponde à OS / cliente solicitado.". Auvo sem a ficha → `502`;
  - substitui a ficha anterior (é um pedido explícito) e atualiza `ticketId` quando a ficha traz um. Sem auditoria (não está na seção Auditoria deste arquivo);
  - limite de 30 pedidos por minuto por IP.
- **Cache:** a sync apaga `overview:v1:{orgId}` ao terminar, com sucesso ou falha (a visão geral conta as falhas). Ela troca a versão `report-data:v1:{orgId}` ao começar e ao terminar, com sucesso ou falha (a cobertura do relatório mostra a competência em andamento e a falha); a ficha técnica também troca essa versão (seção Cache de [relatórios](relatorios.md)).

## Modelo de dados

| Tabela | Colunas principais | Restrições/índices | Origem no D1 |
|---|---|---|---|
| `operations` | `customer_id?`, `kind` (`task`/`ticket`), `source`, `source_id`, `source_period` (`YYYY-MM`), `status`, `owner?` (responsável, até 250 caracteres, para a busca; o `payload` guarda o mesmo texto, ou "Não informado"; migration 0007 copiou o do `payload` dos atendimentos já gravados), `scheduled_at` (tarefa: agendamento; chamado: abertura), `closed_at`, `stage?`, `first_at?` e `sla_due?` (só chamado; migration 0008), `payload` jsonb, `technical_detail` jsonb | `uq_operations__organization_id_kind_source_source_id`, `uq_operations__organization_id_id`, `fk_operations__organization_id_customer_id` (SET NULL só em `customer_id`), `ix_operations__organization_id_customer_id_scheduled_at`, `ix_operations__organization_id_source_period`, `ck_operations__stage` | `integration_records` |
| `sync_state` | PK (`organization_id`, `resource`, `period`), `status`, `count`, `upstream_status`, `error_message`, `started_at`, `finished_at` | `ck_sync_state__status` | `sync_state` |
| `connection_secrets` | PK (`organization_id`, `provider`), `sealed`, `key_version`, `tested_at` | — | `connection_secrets` |

## Auditoria

| Ação | Quando |
|---|---|
| `auvo.credentials_configured` | RF-30 (sem valores) |
| `auvo.sync_started` · `auvo.sync_finished` · `auvo.sync_failed` | RF-31 |

## Cache

Sem chaves próprias no Redis. O JWT do Auvo fica na memória do processo, por organização (ADR-009). A sincronização e a ficha técnica invalidam chaves de outros módulos: `overview:v1` ([artigos e visão geral](artigos-visao-geral.md)) e `report-data:v1` ([relatórios](relatorios.md)).
