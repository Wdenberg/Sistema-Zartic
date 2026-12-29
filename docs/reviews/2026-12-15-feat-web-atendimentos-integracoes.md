# Revisão independente: branch `feat/web-atendimentos-integracoes` (F04, módulo `atendimentos-integracoes`)

**Commit revisado:** HEAD `90316df`. Intervalo `origin/Developer...HEAD`, com quatro commits sobre a base `4e398d4` (merge do PR #25):
- `4dfee26`: a API devolve `customerName` em cada `Operation`;
- `72b09cd`: Atendimentos (`/records`) e Integrações (`/integrations`) em React, com o atalho para a importação de Clientes;
- `e782bff`: remoção das telas legadas;
- `90316df`: E2E.

Diff `git diff origin/Developer...HEAD`: 49 arquivos, +2833 −144. Tarefa: `docs/prompts/frontend/F04-migrar-chamadas-por-modulo.md` com `MÓDULO = atendimentos-integracoes`. Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:** um achado médio e quatro baixos. A branch entrega o que a F04 pede para Atendimentos e Integrações:
- **Telas e rotas:**
  - Atendimentos em `/records` e Integrações em `/integrations`, cada um num *chunk* carregado sob demanda (4,0 e 4,8 KiB gzip);
  - `/#/records` e `/#/integrations` redirecionados, e o menu apontando para as rotas novas.
- **Atendimentos:**
  - lista paginada por cursor, com "Carregar mais";
  - tipo, período e cliente filtrados na API. Na URL vão só o tipo, as datas e o UUID do cliente; o texto da busca de cliente fica na tela;
  - a ficha técnica só na tarefa e só com `records:edit` ou `reports:edit`, como a rota.
- **Integrações:**
  - credenciais em campos de senha, limpos a cada envio e nunca reexibidos, com o `400` no campo e o `502` no aviso;
  - sincronização por etapa, chamados e depois visitas: a falha de uma não bloqueia a outra, e o `400` para na primeira;
  - conferência por competência, com a falha separada de zero (RN-25);
  - "Importar clientes" abre a importação em Clientes pelo `state` do roteador, fora da URL.
- **API:** `customerName` aditivo em `Operation` (listagem e ficha), com a junção filtrando a organização. O `ReportOperation` não muda. OpenAPI, `schema.d.ts`, especificação e fragmento do changelog em dia.
- **Legado:** telas, janelas, formulários e ações de Atendimentos e Integrações saíram do `internal.js`, sem referência pendurada, e a visão geral legada continua desenhando.

Ficam cinco achados:
1. **Média:** depois de uma tentativa recusada (`400` ou `502`), a API Key e o API Token continuam no estado da mutação e no cache de mutações do TanStack Query enquanto a janela está aberta (experimento E1). Os campos são limpos; o que foi enviado, não.
2. **Baixa:** na troca de filtro, enquanto a lista anterior fica na tela, os chamados concluídos e atrasados aparecem como "Aguardando atendimento" (experimento E3). Hoje não aparece, porque o RN-27 deixa todo chamado "A conferir".
3. **Baixa:** data inexistente (`2026-02-30`) ou UUID fora do padrão na URL passam pelo filtro do front e voltam `400` da API, ao contrário do que diz o comentário (experimento E2).
4. **Baixa:** proteções sem teste: fechar e repetir durante a consulta da ficha, o teste da credencial e a sincronização; as releituras entre os dois módulos; os avisos de falha que mantêm a lista; a limpeza do pedido de importação (mutações O4, O5, O6, O9, O10, O11, I4, I10, I11, I14, I18, I20 e I21).
5. **Baixa:** os testes do filtro de cliente esperam o debounce real de 300 ms. É o ponto do achado 4 da revisão de Clientes, que lá foi corrigido com relógio falso.

Há também quatro notas (6 a 9). A 6 é para o mantenedor decidir: a busca livre e os filtros de situação do legado saíram, e os atalhos da visão geral perderam o filtro e o clique na linha.

**Comandos rodados**

Na pasta do repositório, em `90316df`, com as quatro alterações locais do mantenedor presentes, rodaram:
- no front: o `typecheck`, o `lint`, o Vitest e os testes legados;
- na API: o `typecheck`, o `lint` e os testes dos módulos tocados.

As alterações do mantenedor não tocam o `src/` nem a configuração do Vitest. Os testes legados rodaram de novo numa cópia limpa, sem o `core.js` do mantenedor. Build, mutações, experimentos e E2E rodaram numa cópia de `apps/web` e `apps/api` tirada por `git archive 90316df`, na pasta temporária da sessão e fora do repositório, com o `node_modules` ligado por junção.

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (em `apps/web`) | ok |
| `pnpm exec eslint .` (em `apps/web`) | ok, sem saída |
| `pnpm exec vitest run` (em `apps/web`) | ok: 30 arquivos, 306 testes |
| `node --test tests/*.cjs tests/*.mjs` | ok: 10 de 10. Também 10 de 10 na cópia limpa (`git archive 90316df apps/web/tests apps/web/public apps/web/index.html`) |
| `pnpm typecheck` e `pnpm lint` (em `apps/api`) | ok |
| `pnpm exec vitest run src/modules/operations src/modules/reports test/integration/operations.test.ts test/integration/reports.test.ts test/integration/openapi-file.test.ts test/integration/auvo.test.ts --no-file-parallelism` (em `apps/api`) | ok: 9 arquivos, 113 testes. O `openapi-file` confere o `openapi.json` contra o código |
| `git diff --stat origin/Developer...HEAD -- deploy .github pnpm-lock.yaml apps/web/package.json apps/api/package.json apps/web/index.html SPEC.md AGENTS.md DEVELOPER.md docs/ADR apps/api/src/infra apps/api/drizzle` | vazio. Deploy, CI, dependências, `index.html`, `SPEC.md`, documentação normativa, ADRs, infra e migrations da API não mudam |
| Cópia: `openapi-typescript ../api/openapi.json` comparado com `src/api/schema.d.ts` | iguais |
| Cópia: os `components.schemas` do `openapi.json` de `origin/Developer` contra os de `90316df` | só `Operation` e `OperationInput` mudam (campo `customerName`, obrigatório e anulável). `ReportOperation` e `ReportOperationInput` iguais |
| Cópia: `vite build` e `scripts/check-bundle.mjs` | ok: `OperationsModule` 4,0 KiB e `IntegrationsModule` 4,8 KiB gzip; vendor 91,0 KiB (limite 100); carga inicial de `/records` 109,5 KiB e de `/integrations` 110,2 KiB (limite 150); legado ainda carregado 48,0 KiB (nota 8) |
| Cópia: E2E, `E2E_DATABASE_URL=postgres://…@127.0.0.1:15433/postgres pnpm exec playwright test`, com PostgreSQL 16 descartável e as portas 3333 e 3100 livres | ok: 18 de 18 (seed e 17 cenários, três deles de `operations.spec.ts`), 58,9 s |
| Mutação O1: em `RecordsPage.tsx:39`, `customerId` da URL sem a checagem de UUID | 1 teste falha |
| Mutação O2: em `RecordsPage.tsx:62`, ficha só com `records:edit` | 1 teste falha |
| Mutação O3: em `OperationDialog.tsx:54`, botão da ficha também no chamado | Vitest verde (19 de 19). O E2E falha em `operations.spec.ts:113`, com banco novo: coberto só pelo E2E |
| Mutação O4: em `OperationDialog.tsx:47`, fechar a janela durante a consulta da ficha | Vitest verde (achado 4) |
| Mutação O5: em `OperationDialog.tsx:51`, "Fechar" habilitado durante a consulta | Vitest verde (achado 4) |
| Mutação O6: em `OperationDialog.tsx:58`, "Consultar ficha do Auvo" habilitado durante a consulta | Vitest verde (achado 4) |
| Mutação O7: em `OperationDialog.tsx:36`, ficha sem reler a lista | 1 teste falha |
| Mutação O8: em `RecordsPage.tsx:55`, consulta com o período invertido | 1 teste falha |
| Mutação O9: em `RecordsPage.tsx:78`, "Atualizar" sem reler a conferência | Vitest verde (achado 4) |
| Mutação O10: em `RecordsPage.tsx:152`, sem o aviso de falha ao reler | Vitest verde (achado 4) |
| Mutação O11: em `RecordsPage.tsx:185`, sem o erro do "Carregar mais" | Vitest verde (achado 4) |
| Mutação O12: em `RecordsPage.tsx:65`, nome do cliente da URL sem vir dos atendimentos | 1 teste falha |
| Mutação O13: em `RecordsPage.tsx:60`, filtro de cliente só com `customers:view` | 1 teste falha |
| Mutação O14: em `RecordsPage.tsx:119`, filtro de cliente sem escopo | 1 teste falha |
| Mutação O15: em `status.ts:27`, chamado com `needsMapping` sem o "A conferir" (RN-27) | 1 teste falha |
| Mutação O16: em `operations/api.ts:82`, busca de cliente com texto vazio | Vitest verde (sem efeito visível: a lista só aparece com texto) |
| Mutação O17: em `operations/api.ts:38`, lista sem o `customerId` | 1 teste falha |
| Mutação O19: em `RecordsPage.tsx:55`, sem `keepPreviousData` | Vitest verde (o "Buscando…" não tem teste; detalhe) |
| Mutação O20: em `OperationDialog.tsx:34`, sem mostrar a ficha recebida | 1 teste falha |
| Mutação O21: em `CustomerFilter.tsx:77`, a busca não é limpa ao escolher o cliente | Vitest verde (detalhe) |
| Mutação O22: em `status.ts:47`, sem o ID do Auvo do cliente não importado | 2 testes falham |
| Mutação I1: em `CredentialsDialog.tsx:44`, sem limpar os campos no envio | 1 teste falha |
| Mutação I2: em `CredentialsDialog.tsx:29`, sem `gcTime: 0` | 1 teste falha |
| Mutação I3: em `CredentialsDialog.tsx:85`, fechar durante o teste da conexão | 1 teste falha |
| Mutação I4: em `CredentialsDialog.tsx:89`, "Cancelar" habilitado durante o teste | Vitest verde (achado 4) |
| Mutação I6: em `CredentialsDialog.tsx:38`, sem o foco no campo recusado | 1 teste falha |
| Mutação I7: em `CredentialsDialog.tsx:31`, sem gravar o estado novo da conexão na consulta | 1 teste falha |
| Mutação I8: em `SyncDialog.tsx:44`, o `400` não para na primeira etapa | 1 teste falha |
| Mutação I9: em `SyncDialog.tsx:44`, qualquer erro para a sequência | 2 testes falham |
| Mutação I10: em `SyncDialog.tsx:89`, fechar durante a sincronização | Vitest verde (achado 4) |
| Mutação I11: em `SyncDialog.tsx:69`, sincronização sem reler Atendimentos | Vitest verde (achado 4) |
| Mutação I12: em `SyncDialog.tsx:68`, sincronização sem reler a conferência | 1 teste falha |
| Mutação I13: em `SyncDialog.tsx:106`, "Iniciar sincronização" habilitado durante a execução | Vitest verde. A trava do `onSubmit` (`:80`) ainda impede a segunda execução |
| Mutação I14: em `SyncDialog.tsx:103`, "Cancelar" habilitado durante a sincronização | Vitest verde (achado 4) |
| Mutação I15: em `sync-state.ts:15`, visitas antes dos chamados | 1 teste falha |
| Mutação I16: em `IntegrationsPage.tsx:39`, atalho de importação com `integrations:edit` | 2 testes falham |
| Mutação I17: em `CustomersPage.tsx:47`, importação aberta pelo atalho sem `customers:edit` | Vitest verde, 64 de 64 (trava defensiva; achado 4) |
| Mutação I18: em `CustomersPage.tsx:50`, o pedido de abrir a importação fica no histórico | Vitest verde, 64 de 64 (achado 4) |
| Mutação I19: em `sync-state.ts:46`, conferência com o estado da carteira | 2 testes falham |
| Mutação I20: em `SyncCoverage.tsx:93`, resumo de Atendimentos com o estado da carteira | Vitest verde, 35 de 35 (achado 4) |
| Mutação I21: em `SyncCoverage.tsx:94`, resumo de Atendimentos sem o erro | Vitest verde, 35 de 35 (achado 4) |
| Mutação I22: em `IntegrationsPage.tsx:107`, "Sincronizar atendimentos" sem `integrations:edit` | 1 teste falha |
| Mutação I23: em `IntegrationsPage.tsx:79`, selo da conexão antes da resposta | 4 testes falham |
| Mutação A1: em `operations.repository.ts:135`, junção sem a organização | verde, 61 de 61. Mutação equivalente: a FK composta `fk_operations__organization_id_customer_id` já impede cliente de outra organização |
| Mutação A2: em `operations.repository.ts:175`, `innerJoin` na listagem | 2 testes falham (o atendimento sem cliente some) |
| Mutação A3: em `operations.repository.ts:249`, ficha devolvida sem o nome do cliente | 1 teste falha |
| Mutação A4: em `reports.schemas.ts:250`, `ReportOperation` com `customerName` | 6 testes falham (relatórios e `openapi-file`) |
| Mutação A5: em `operations.service.ts:57`, `customerName` sempre `null` | 6 testes falham |
| Experimento E1 (teste temporário na cópia): credenciais fictícias, `PUT` respondendo `502` e depois `400`; com a janela aberta, `client.getMutationCache().getAll().map((m) => m.state.variables)` | nos dois casos, `[{"apiKey":"chave-ficticia","apiToken":"token-ficticio"}]`, com os dois campos já vazios. Depois de "Cancelar", `[]` (achado 1) |
| Experimento E2 (script na cópia): as expressões `DAY` e `UUID` de `RecordsPage.tsx:23-24` contra `z.iso.date()` e `z.uuid()` da API | `2026-02-30` e `2026-13-01` passam no front e a API recusa; `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa` e `00000000-0000-0000-0000-000000000001` também (achado 3) |
| Experimento E3 (teste temporário na cópia): um chamado concluído e um atrasado, `needsMapping: false`; troca do tipo com a resposta pendente | antes: "Concluído \| Atendimento atrasado"; durante o "Buscando…": "Aguardando atendimento \| Aguardando atendimento" (achado 2) |
| Experimento E4 (script na cópia, com o arnês `vm` de `tests/legacy-session.mjs`): visão geral legada (`#/home`) com um chamado e escopos de Atendimentos e Integrações | desenha sem erro: "Atendimentos em destaque" com a linha do chamado (agora `<div>`), links `#/reports`, `#/records` e `#/integrations`, ações `reload` e `dashboard` (nota 6) |

As mutações foram restauradas pelo próprio script, arquivo a arquivo, e a O3 foi restaurada depois do E2E. Os testes e scripts dos experimentos saíram da cópia. O contêiner do PostgreSQL foi removido. As junções do `node_modules` foram desfeitas antes de apagar a cópia, e o `node_modules` real continua intacto. A cópia foi apagada. No fim, `git status` mostra só as quatro alterações locais do mantenedor, que esta revisão não tocou nem revisou.

## Achados

### 1. Média: depois de uma tentativa recusada, as credenciais do Auvo continuam no estado da mutação e no cache de mutações

- **Onde:**
  - `apps/web/src/modules/integrations/components/CredentialsDialog.tsx:27-34`: `useMutation({ mutationFn: saveAuvoCredentials, gcTime: 0, … })`. A variável da mutação é o próprio corpo, `{ apiKey, apiToken }`;
  - `CredentialsDialog.tsx:44-45`: `setValues(EMPTY)` limpa os campos, e `save.mutate({ apiKey, apiToken })` entrega as credenciais à mutação;
  - `IntegrationsPage.test.tsx:196-217`: o único teste que olha o cache de mutações roda depois do sucesso, com a janela já fechada. Os testes do `400` e do `502` (`:161-194`) não olham.
- **Defeito:**
  - O TanStack Query guarda as variáveis em `mutation.state.variables`, que o componente também expõe em `save.variables`. O `gcTime: 0` só remove a mutação quando ela fica sem observador, isto é, quando a janela fecha.
  - Depois de um `400` ou de um `502`, a janela continua aberta para a pessoa tentar de novo, e o que ela enviou continua na memória.
  - No experimento E1, a leitura do cache de mutações devolve `[{"apiKey":"chave-ficticia","apiToken":"token-ficticio"}]` depois do `502` e depois do `400`, com os campos já vazios. As credenciais somem só com "Cancelar".
  - Isso contraria a garantia que o módulo declara: o cabeçalho do teste diz "campos sempre limpos (nada fica no cache)" (`IntegrationsPage.test.tsx:13`). Contraria também a regra desta revisão para a área sensível: a credencial não fica em estado nem em cache de mutação depois do envio.
- **Cenário:**
  - o Auvo está fora do ar ou lento, e o teste volta `502` com credenciais **válidas**;
  - a pessoa deixa a janela aberta e vai conferir o token no Auvo;
  - enquanto isso, o API Token, que lê toda a base do Auvo da empresa, fica legível por qualquer código da página e pelas ferramentas de desenvolvedor, no estado do componente. Some quando a janela fecha.
- **Por que média, e não alta:** nada vai para disco, URL, log ou servidor, e ler exige código rodando na própria página ou acesso à máquina com a sessão e a janela abertas. Mas é a área sensível desta branch, a garantia é explícita e a correção é pequena.
- **Correção sugerida:**
  - não passar as credenciais como variável da mutação. Por exemplo: guardar o corpo num `useRef`, que o `mutationFn` lê e zera antes de chamar `saveAuvoCredentials`, e chamar `save.mutate()` sem argumento. Ou chamar `saveAuvoCredentials` direto, com um estado próprio de "testando" e de erro;
  - nos testes do `400` e do `502`, conferir com a janela ainda aberta que nem o `state` das mutações nem o das consultas contêm o que foi digitado.

### 2. Baixa: na troca de filtro, os chamados concluídos e atrasados aparecem como "Aguardando atendimento"

- **Onde:** `apps/web/src/modules/operations/pages/RecordsPage.tsx:66-67`: `const now = operations.dataUpdatedAt`, que vai para `operationStatus(operation, now)` (`OperationList.tsx:14`).
- **Defeito:**
  - com `placeholderData: keepPreviousData` (`RecordsPage.tsx:55`), a consulta do filtro novo começa com `dataUpdatedAt = 0` e mostra as linhas do filtro anterior;
  - com `now = 0`, nenhum prazo venceu e nada foi concluído, e `status.ts:29-33` devolve "Aguardando atendimento" para todo chamado sem `needsMapping`;
  - no experimento E3, "Concluído | Atendimento atrasado" vira "Aguardando atendimento | Aguardando atendimento" durante o "Buscando…" e volta quando a resposta chega.
- **Cenário:** hoje não aparece, porque, pelo RN-27, todo chamado sincronizado tem `needsMapping = true` e mostra "A conferir". Vai aparecer quando o mapeamento do AuvoDesk for conferido e os prazos vierem preenchidos: a cada troca de tipo, período ou cliente, a lista pisca com a situação errada.
- **Correção sugerida:**
  - guardar o último `dataUpdatedAt` diferente de zero (num `useRef`), ou usar o horário da leitura anterior enquanto `isPlaceholderData`;
  - teste com um chamado concluído e um atrasado, a resposta do filtro novo pendente (`deferred`) e os selos conferidos durante o "Buscando…".

### 3. Baixa: data inexistente ou UUID fora do padrão na URL passam pelo front e voltam `400`

- **Onde:** `RecordsPage.tsx:23-24` (`DAY` e `UUID`) e o comentário de `:27-28`: "Valor fora do formato é ignorado, em vez de ir para a API e voltar 400".
- **Defeito:** as expressões do front são mais largas que as da API (`operations.schemas.ts`, `listOperationsQuerySchema`: `z.iso.date()` e `z.uuid()`). No experimento E2:
  - `2026-02-30` e `2026-13-01` passam no `DAY`, e a API recusa;
  - `aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa` passa no `UUID`, que não confere versão nem variante, e a API recusa.
- **Cenário:**
  - favorito ou link editado à mão. A lista dá lugar a "Dados inválidos. Revise os campos destacados.", sem campo destacado, e "Tentar novamente" repete o mesmo `400`;
  - o `<input type="date">` não mostra a data inválida (o navegador a descarta), então a pessoa não vê o que está errado. Sai escolhendo outra data ou outro cliente;
  - pelo uso normal não acontece: o campo de data só produz datas válidas, e o UUID vem da busca.
- **Correção sugerida:**
  - conferir o dia no calendário. O `lib/format.ts` já tem a conta, em `utcDay` (`:19`, hoje não exportada);
  - conferir o UUID com a regra do Zod (versão de 1 a 8 e variante de `8` a `b`, além do nil);
  - acrescentar `2026-02-30` e um UUID sem versão ao teste de `RecordsPage.test.tsx:204-211`.

### 4. Baixa: proteções sem teste

Mutações que deixam a suíte verde (Vitest de `src/modules/operations`, `integrations` e, quando indicado, `customers`):
- **Ficha técnica durante a consulta (O4, O5 e O6):**
  - `OperationDialog.tsx:47` impede fechar por Esc ou "Fechar janela", `:51` desabilita "Fechar" e `:58` desabilita "Consultar ficha do Auvo";
  - sem a última, dois cliques fazem duas leituras no Auvo, porque o `onClick` não tem outra trava.
- **Teste da credencial e sincronização em andamento (I4, I10 e I14):**
  - "Cancelar" da credencial (`CredentialsDialog.tsx:89`), e fechar e "Cancelar" da sincronização (`SyncDialog.tsx:89` e `:103`);
  - fechada no meio, a sincronização continua, mas o resultado de cada etapa se perde.
  - Sem a trava do botão "Iniciar" (I13), a suíte também passa, mas aí a trava do `onSubmit` (`SyncDialog.tsx:80`) ainda impede a segunda execução.
- **Releituras entre os dois módulos (I11 e O9):** a sincronização relê a lista de Atendimentos (`SyncDialog.tsx:69`), e o "Atualizar" de Atendimentos relê a conferência (`RecordsPage.tsx:78`). Nenhum teste confere essas releituras.
- **Avisos de falha que mantêm a lista (O10, O11 e I21):** a falha ao reler (`RecordsPage.tsx:152`), a do "Carregar mais" (`:185`) e a do resumo da sincronização em Atendimentos (`SyncCoverage.tsx:94`). É o mesmo ponto do M20 da revisão de Clientes.
- **O pedido de abrir a importação vale uma vez (I18):**
  - `CustomersPage.tsx:49-51` apaga o `state` do histórico. Sem isso, recarregar `/customers` reabre a janela;
  - o teste (`IntegrationsPage.test.tsx:360-363`) só fecha a janela, o que passa com ou sem a limpeza;
  - a trava `canEdit &&` (`CustomersPage.tsx:47`, I17) também passa sem teste. Ela é defensiva, porque o atalho só aparece com `customers:edit`.
- **A carteira fora do resumo de Atendimentos (I20):**
  - `SyncCoverage.tsx:93` tira os estados de `customers`, que a versão Sites também registrava (`SyncStateResource` inclui `customers`);
  - sem o filtro, a linha sai sem rótulo, porque `RESOURCE_LABELS` não tem `customers`;
  - só a conferência de Integrações tem teste disso (I19).
- **Botão da ficha só na tarefa (O3):** coberto pelo E2E (`operations.spec.ts:113` falha com a mutação), não pelo Vitest. Fica registrado, sem pedir teste novo.

**Testes sugeridos:**
- ficha com a consulta pendente (`deferred`): Esc e "Fechar janela" mantêm a janela, "Fechar" fica desabilitado e o segundo clique não gera outro `POST`;
- o mesmo para "Cancelar" da credencial e para a janela da sincronização;
- depois de sincronizar em Integrações, um novo `GET /api/operations` ao voltar a Atendimentos dentro dos 30 s do `staleTime`;
- "Atualizar" em Atendimentos com um novo `GET` da conferência;
- falha ao reler a lista, no "Carregar mais" e no resumo: o aviso aparece e as linhas continuam;
- montar `/customers` de novo com o mesmo `history.state` depois do atalho, sem reabrir a janela;
- resumo de Atendimentos com um estado `customers` na resposta.

### 5. Baixa: os testes do filtro de cliente esperam o debounce real de 300 ms

- **Onde:**
  - `RecordsPage.test.tsx:213-244` e `:246-257` digitam no filtro de cliente e esperam o resultado com `findByRole`/`findByText`, cujo limite padrão é 1000 ms;
  - o resultado depende do `useDebouncedValue` de 300 ms (`CustomerFilter.tsx:26`), com temporizador real.
- **Regra:**
  - o ADR-013 §2.8 e o `AGENTS.md` §5 pedem testes sem horário real;
  - na revisão de Clientes, o mesmo ponto virou o achado 4 e foi corrigido com `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })` e `vi.advanceTimersByTime(300)` (`CustomersPage.test.tsx:76-80`).
- **Cenário:** numa máquina carregada, debounce, renderização e resposta simulada passam de 1 s, e o teste falha sem defeito no código. Nas rodadas desta revisão, não falhou fora das mutações que mexiam na própria busca.
- **Correção sugerida:** o mesmo relógio falso de `CustomersPage.test.tsx` nesses dois testes.

## Notas

### 6. A busca livre e os filtros de situação saíram, e a visão geral perdeu atalhos: levar ao mantenedor

- **No legado** (`internal.js` em `origin/Developer`, `filteredRecords()` e `recordsPage()`), Atendimentos tinha:
  - busca por texto no título, no número da OS ou do chamado, no responsável e no cliente ("Buscar protocolo, cliente ou responsável...");
  - os filtros "Chamados em aberto", "Prazos vencidos" e "Concluídos", além do tipo.
- **Na tela nova,** o tipo, o período e o cliente são filtrados na API (RF-35). `GET /api/operations` não tem `q`, e o ADR-013 §2.5 proíbe filtrar no cliente sobre a base. Está de acordo com a especificação.
- **Na visão geral legada** (`homePage()`, experimento E4):
  - os cartões "Chamados em aberto", "Prazos vencidos" e "Chamados concluídos" levavam à lista com o filtro (`data-filter`). Agora levam a `/records` sem filtro;
  - as linhas de "Atendimentos em destaque" abriam o atendimento (`data-action="record"`). Agora são `<div>` e não abrem nada, mas mantêm o fundo de *hover* do `.ticket-row` (`styles.css`), como se fossem clicáveis. O commit `e782bff` registra a mudança.
- **O que se perde hoje:**
  - pelo RN-27, todo chamado tem `needsMapping = true`. Os filtros de situação do legado já voltavam vazios, e os cartões mostravam "—";
  - a perda real é a busca pelo número da OS ou do chamado, que é o que a equipe vê no Auvo, e o clique na linha da visão geral.
- **Sugestão:**
  - registrar no relatório de entrega e no `docs/TAREFAS-RESTANTES.md`, para a F04 de `artigos-visao-geral`, que reescreve a visão geral;
  - se o mantenedor quiser a busca pelo número, é mudança da API e do RF-35 (`q` em `source_id` e no título), numa tarefa própria, com a especificação atualizada. Os filtros de situação dependem do mapeamento do RN-27.

### 7. `operations` e `integrations` importam um do outro

- `RecordsPage.tsx` importa `integrationsKeys` e `SyncSummary` de `integrations`. `SyncDialog.tsx` importa `operationsKeys` de `operations`. `IntegrationsPage.tsx` importa `OPEN_IMPORT_STATE` de `customers`.
- Funciona: o Vite separa os *chunks*, e os dois módulos são o mesmo parâmetro da F04 (ADR-013 §2.2). Nenhuma regra do front proíbe.
- Vale saber na F06: o resumo da sincronização entra no código de Atendimentos. O orçamento do §2.12 mede juntos os módulos que viviam no `internal.js`.

### 8. Orçamento de bundle

- `OperationsModule` 4,0 KiB e `IntegrationsModule` 4,8 KiB gzip. Carga inicial de `/records` 109,5 KiB e de `/integrations` 110,2 KiB, abaixo dos 150. Vendor 91,0 KiB, sem biblioteca nova.
- O legado ainda carregado caiu para 48,0 KiB. Clientes tinha medido 52,3 KiB.
- Os números vão para a descrição do PR (ADR-013 §2.12: "Até lá, cada PR informa os números").

### 9. Pequenos detalhes

- **Conexão com erro de leitura:**
  - se `GET /api/integrations/auvo` falha, `configured` fica `false` (`IntegrationsPage.tsx:43`);
  - o botão diz "Configurar Auvo", e a janela omite "A conexão nova substitui a atual só se passar no teste." (`replacing`, `:166`), mesmo com uma conexão gravada;
  - a API continua testando antes de gravar, então nada se perde: é só o texto.
- **Gerenciador de senhas (não conferido no navegador):**
  - os campos são `type="password"` com `autocomplete="new-password"`, como no legado (`showConfigure()` em `origin/Developer`);
  - alguns navegadores oferecem gerar uma senha nesse campo ou salvar o que foi digitado, o que contraria o aviso "não são … guardadas neste navegador";
  - herdado e fora do escopo; vale olhar na F06.

## Conferido sem achado

- **Contrato da API:**
  - `customerName` é aditivo: `operationSchema` estende `operationFieldsSchema` (Zod), na listagem e na resposta da ficha;
  - o `ReportOperation` usa `operationFieldsSchema` e não muda (A4 e comparação dos schemas);
  - `openapi.json` confere com o código (`openapi-file`), e o `schema.d.ts` regenerado é igual ao commitado;
  - `docs/spec/auvo-atendimentos.md` descreve o campo, e o fragmento `docs/changelog/unreleased/feat-web-atendimentos-integracoes.md` tem o nome da branch. O `SPEC.md` não muda de versão.
- **Organização:**
  - listagem e leitura por id filtram `operations.organization_id` do principal, e a junção nova repete a organização (`operations.repository.ts:135`);
  - sem esse predicado a suíte passa (A1), mas a mutação é equivalente: a FK composta impede vincular cliente de outra organização. O predicado fica como defesa em profundidade;
  - os testes de isolamento já existentes (organização B) passam.
- **Ficha salva e relida:** o `UPDATE … RETURNING` devolve só o id, e a leitura seguinte traz o nome (A3). É uma consulta a mais, sem transação, como já era a gravação da ficha.
- **Segurança e privacidade no front:**
  - nenhum `innerHTML`, `dangerouslySetInnerHTML`, `console.*`, `any`, `@ts-*`, `eslint-disable`, `TODO`, `localStorage` ou `fetch` fora de `src/api/` nos arquivos novos. O `innerHTML` de `Shell.test.tsx:20` é do *stub* do legado e não é desta branch;
  - o teste "conteúdo do Auvo vira texto" usa `<img src=x onerror=…>` no título e confere que nenhuma `<img>` aparece;
  - credenciais: campos limpos a cada envio, com sucesso ou falha (I1), `gcTime: 0` (I2) e nunca na URL. `GET /api/integrations/auvo` devolve só `configured` e `testedAt`. O `ApiError` não guarda o corpo, e o `400` da API traz só campo e mensagem (`error-handler.ts:73-76`). A ressalva é o achado 1.
- **URL:** só `kind`, `from`, `to` e `customerId` (UUID). O texto da busca de cliente fica no componente (Vitest e E2E conferem que a URL não tem o nome). O pedido de importação vai no `state` do histórico.
- **Escopos (tela e API):**
  - `/records` exige `records:view` e `/integrations` exige `integrations:view`. Sem eles, "Área sem permissão" sem chamar a API (Vitest e E2E);
  - ficha técnica: `records:edit` ou `reports:edit` (O2), como `canAny('records:edit', 'reports:edit')`;
  - filtro de cliente: `customers:view` ou `reports:view` (O13 e O14), como `GET /api/customers`;
  - configurar e sincronizar: `integrations:edit` (I22); "Importar clientes": `customers:edit` (I16). A consulta ao Auvo dentro da importação continua exigindo também `integrations:edit`;
  - a conferência é lida com `records:view` ou `integrations:view`, como `sync.routes.ts:48`;
  - `403` forçado no E2E, com a mensagem certa, para `PUT …/credentials`, `POST …/sync` e `POST …/technical-detail`.
- **Auvo somente leitura:** o front só chama a nossa API. O E2E nunca chega ao Auvo: credencial em branco para no `400`, sincronizar e consultar a ficha sem credencial param no `422`, e quem só consulta para no `403` do guard.
- **Sincronização:**
  - chamados e depois visitas (I15), como o legado;
  - a falha de uma etapa não bloqueia a outra (I9), e o `400` para na primeira e vai para o campo (I8);
  - `409`, `422` e `502` aparecem em cada etapa, com o HTTP do Auvo no selo;
  - a conferência é relida (I12), e a falha não vira zero (RN-25);
  - o Caddy dá 15 minutos à rota de sincronização, e o cliente HTTP do front não tem limite de tempo.
- **Lista:** `useInfiniteQuery` com `nextCursor` e "Carregar mais"; filtros na API (O17); período invertido sem consulta (O8); carga, vazio (com e sem filtro, com e sem `integrations:view`) e erro com nova tentativa.
- **Ficha técnica:** consultada só a pedido; a resposta substitui a anterior e aparece na janela (O20); a lista é relida (O7); `422` e `502` na janela, com o `requestId`.
- **409:** não se aplica. A credencial não tem `revision` (a última gravação vence, `auvo-atendimentos.md`), e o `409` da sincronização é "outra execução em andamento", tratado na etapa e testado.
- **Remoção do legado:**
  - não restam no `internal.js` `recordsPage`, `integrationsPage`, `recordResults`, `filteredRecords`, `showRecord`, `showSync`, `runSync`, `syncOverview`, `showConfigure`, `support`, `monthLabel`, `dt`, `recordQuery`, `recordFilter`, `real.history`, `real.configured`, os ids `sync-form`, `sync-month`, `sync-progress`, `auvo-config-form`, `record-search`, `record-filter` e `record-results`, nem as ações `record`, `configure`, `operations`, `support` e `refresh-record-detail`;
  - `api('auvo/technical-detail')` continua em dois lugares, ambos da revisão técnica dos relatórios, que sai na F04 de `relatorios`;
  - o `route()` e o `editActions` não tratam mais `records` e `integrations`. Os links que sobram (`#/records` e `#/integrations` na visão geral, `firstPageLink()`, `applyPermissions()`) passam pelo redirecionamento do app;
  - a visão geral legada desenha sem erro (E4);
  - o CSS removido (`.sync-history`, `.pending-box`, `.result-count`) não tem uso em `public/` nem em `src/`. O CSS novo de `app.css` é todo usado pelos componentes, e os estilos inline do legado viraram classes.
- **Testes legados:** `tests/legacy-session.mjs` passou a usar Relatórios como exemplo e confere que o código removido não existe mais. `tests/legacy-bridge.mjs` perdeu a checagem do `upstreamStatus` na sincronização legada, agora em `sync-state.test.ts`.
- **Rotas:** `MIGRATED_MODULE_IDS` ganhou `records` e `integrations`. O `deploy/Caddyfile` já tinha `/records` e `/integrations` na lista do app, e `Shell.test.tsx` trocou o exemplo de módulo legado para `reports`.
- **E2E:**
  - o seed grava os atendimentos direto no banco descartável, com dados fictícios (`*.invalid`, "Residencial Atendimento E2E", OS 9001 a 9052);
  - cobre: credencial em branco com `400` e foco; sincronização sem credencial com `422` nas duas etapas, gravada na conferência; o atalho da importação; 50 por página e "Carregar mais"; tipo, período e cliente na URL e na API; o chamado sem botão de ficha; a ficha com `422`; os favoritos antigos; quem só consulta, com os `403` forçados; e quem não tem acesso;
  - `retries: 0` e `workers: 1`, sem `sleep`.
- **Acessibilidade básica:** rótulos em todos os campos (a busca de cliente com texto só para leitor de tela), `caption` e `scope` na conferência, `role="status"` nas cargas e avisos, `role="alert"` nos erros, `aria-invalid` e `aria-describedby` na credencial e na competência, e o foco no campo recusado (I6).

## Qualidade dos testes

- **O que o prompt da F04 pede está coberto:**
  - Playwright do fluxo principal: Integrações sem credencial, sincronização recusada, atalho da importação, lista com filtros e paginação, e a ficha;
  - `403`: ações ocultas sem escopo (Vitest e E2E) e chamadas forçadas com a mensagem certa (E2E);
  - componente: carga, vazio e erro nas duas telas, `400` no campo (credencial e competência) e o `409` da sincronização. O `409 REVISION_CONFLICT` não se aplica.
- **Mutações que quebram a suíte:** O1, O2, O7, O8, O12 a O15, O17, O20, O22, I1 a I3, I6 a I9, I12, I15, I16, I19, I22, I23 e A2 a A5. A O3 quebra só o E2E.
- **Lacunas:**
  - as proteções do achado 4;
  - as credenciais no cache depois de uma falha (achado 1);
  - as datas e UUIDs que a API recusa (achado 3);
  - a situação dos chamados durante a troca de filtro (achado 2).
- **Dependência de tempo:** o filtro de cliente espera o debounce real (achado 5). A sincronização usa data falsa (`vi.useFakeTimers({ toFake: ['Date'] })`) para a competência sugerida, e os selos de situação usam prazos fixos.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ typecheck da API e do front sem erros.
- ✅ lint da API e do front sem erros.
- ✅ testes:
  - front: Vitest 306 de 306 e legados 10 de 10 (também na cópia limpa);
  - API: os módulos tocados, o `openapi-file` e o `auvo`, 113 testes. A suíte inteira não foi rodada (ver "Fora da revisão");
  - E2E: 18 de 18.
- ✅ sem `console.log`, `any` ou `TODO` no código novo.

**Segurança**
- N/A `config.access`: nenhuma rota nova ou alterada; a resposta de duas rotas ganhou um campo. No front, as telas e ações seguem os escopos das rotas (ver "Conferido sem achado").
- ✅ `organization_id`: a junção nova repete a organização do principal, e a FK composta garante o mesmo.
- Com ressalva (achado 1): nenhum segredo em resposta, log, auditoria, URL ou teste (os testes usam `chave-ficticia` e `token-ficticio`). Mas as credenciais enviadas ficam na memória da página, no cache de mutações, enquanto a janela está aberta depois de uma falha.
- ✅ entradas com limite no front iguais aos da API (credencial 2000, busca de cliente 120). A validação de fato é da API.

**Banco**
- N/A migration, nomes e índices: o schema não mudou; a leitura ganhou um `LEFT JOIN` pela PK do cliente.
- N/A transação e auditoria: nenhuma escrita nova.

**Contratos e documentação**
- ✅ schemas de resposta: `customerName` no Zod de `Operation`, no `openapi.json` e no `schema.d.ts`; `/docs` mostra o campo.
- ✅ especificação e fragmento do changelog atualizados (`auvo-atendimentos.md`; `docs/changelog/unreleased/feat-web-atendimentos-integracoes.md`).
- ✅ ADR: nenhum alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

**Operação**
- N/A auditoria: o front não audita. Credencial e sincronização já são auditadas pela API (`auvo.credentials_configured`, `auvo.sync_*`).
- N/A logs e métricas: nenhuma integração externa nova; o front só chama a nossa API.
- ✅ cache: nenhum cache de servidor novo. No React Query, chaves `[módulo, recurso, parâmetros]` e invalidação por prefixo (ADR-013 §2.5), com a ressalva do achado 1.

## Fora da revisão

- **Navegador real:** o E2E rodou no Chromium do Playwright, sem conferência visual e sem Firefox ou WebKit. O comportamento do gerenciador de senhas (nota 9) não foi conferido.
- **Suíte inteira da API:** não rodada. Rodaram os testes dos módulos tocados (`operations` e `reports`), o `openapi-file` e o `auvo`, sem paralelismo.
- **Alterações locais do mantenedor:** não foram revisadas nem tocadas: `apps/web/public/legacy/core.js`, `apps/web/public/questionarios/financeiro.html`, `apps/web/public/questionarios/index.html` e `apps/web/vite.config.ts`. O E2E rodou na cópia limpa, sem elas.
- **Relatório de entrega do autor:** não está no repositório nesta branch, e não foi conferido.
- **CI no GitHub:** não conferida. O `schema.d.ts` foi regenerado e comparado localmente, e o `openapi-file` passou.

**Recomendação:** corrigir o achado 1 antes de abrir o PR (média, na área sensível). Como a correção mexe no tratamento da credencial, vale uma revisão curta do commit dela (`DEVELOPER.md` §7.3, item 4). Os achados 2 a 5 são baixos e cabem no mesmo commit: o horário da leitura na troca de filtro, a validação das datas e do UUID da URL, os testes do achado 4 e o relógio falso no filtro de cliente. A nota 6 é decisão do mantenedor e, se ele aceitar como está, vai para o relatório de entrega e para o `docs/TAREFAS-RESTANTES.md`.

## Revisão do commit de correções (`72fed68`)

**Commit revisado:** `72fed68` ("fix(web): address the review of Atendimentos and Integrações"), sozinho: 6 arquivos, +219 −22, todos em `apps/web/src`. A revisão foi feita por uma sessão nova do agente, sem o histórico de quem escreveu (`DEVELOPER.md` §7.3, item 4). O foco foi o achado 1, e foram conferidos também os achados 2 a 5 e o aviso da nota 9.

O autor continuou trabalhando durante a revisão: a pasta de trabalho chegou a ter `RecordsPage.tsx` alterado, e depois entrou o commit `7630526`, que fica fora desta revisão. Por isso, tudo o que vale para `72fed68` rodou numa cópia limpa (`git archive 72fed68`).

**Resultado: o achado 1 está corrigido.**
- A API Key e o API Token não viram mais `variables` da mutação, e nada no cache de mutações ou de consultas os guarda depois do envio, com a janela aberta ou fechada (E1, E8 e C1).
- Também não ficam no `failureReason` nem no `error`, no DOM ou no estado do componente, nas duas fibras do React, depois da resposta.
- Os achados 2 a 5 e a nota 9 foram tratados. Os testes novos derrubam as mutações que a revisão anterior deixava verdes: O4 a O6, O9 a O11, I4, I10, I11, I13, I14, I18, I20 e I21.

Ficam três achados baixos, nenhum deles regressão:
- **R1. Baixa:** sem rede, a mutação pausa antes de ler a referência, que guarda a credencial até a rede voltar. A janela não deixa cancelar e, se a tela sai, o `PUT` vai depois. Já acontecia antes do commit, e com a credencial também no cache.
- **R2. Baixa:** o achado 2 foi corrigido para o caso relatado, mas não para todos, e a correção não tem teste.
- **R3. Baixa:** o `gcTime: 0` perdeu o teste que tinha. A zeragem da referência não tem teste.

**Comandos rodados**

| Comando | Resultado |
|---|---|
| Cópia (`git archive 72fed68 apps/web apps/api/src deploy`, com os três `node_modules` ligados por junção): `tsc -p tsconfig.app.json` e `tsc -p tsconfig.node.json` | ok. Foi usado `-p` em vez de `-b` para não gravar `tsbuildinfo` no `node_modules` real pela junção |
| Cópia: `eslint .` (em `apps/web`) | ok, sem saída |
| Cópia: `vitest run` (em `apps/web`), suíte inteira | ok: 30 arquivos, 312 testes (306 antes, mais 6 novos). Ok em duas rodadas com os workers padrão e numa com `--maxWorkers=4` |
| Cópia: a primeira rodada com os workers padrão (30 processos), com a máquina ocupada pelo autor | 5 testes passaram do tempo, todos de antes deste commit, como o `AuditPage` e o "carregando" de `RecordsPage`. O `caddy-routes` também falhou, porque a cópia ainda não tinha o `deploy/`. Nas rodadas seguintes, verde. Os testes novos não falharam |
| Pasta do repositório, no fim (HEAD já em `7630526`): `pnpm typecheck` e `pnpm exec vitest run src/modules/integrations src/modules/operations src/modules/customers` | ok: 7 arquivos, 89 testes. Uma tentativa anterior do `typecheck` falhou com `TS6053` porque um `e2e/zz-visual.spec.ts` temporário do autor sumiu durante a leitura, sem relação com o commit |
| `pnpm lint` (em `apps/web`, na pasta do repositório) | ok |

**Mutações** (na cópia, uma de cada vez, rodando o Vitest dos módulos tocados, sempre restauradas):

| Mutação | Resultado |
|---|---|
| C1: `CredentialsDialog.tsx:30-34` e `:52` voltam ao código anterior (`mutationFn: saveAuvoCredentials` e `save.mutate({ apiKey, apiToken })`) | 3 testes falham: o `400` e o `502` com a janela aberta, e o "salvas" durante o envio |
| C2: `CredentialsDialog.tsx:32`, a referência é lida e não é zerada | verde (R3) |
| C3: `CredentialsDialog.tsx:35`, sem `gcTime: 0` | verde (R3). Era a I2 da revisão anterior, que derrubava 1 teste |
| C4: `IntegrationsPage.tsx:167`, `replacing={configured}` | 1 teste falha ("erro ao ler a conexão") |
| I4: "Cancelar" da credencial habilitado durante o teste | 1 teste falha |
| I10, I11, I13 e I14: na janela de sincronização, fechar, não reler Atendimentos, e "Iniciar" e "Cancelar" habilitados durante a execução | 1 teste falha em cada uma ("em andamento: a janela não fecha nem cancela…") |
| I17: `CustomersPage.tsx:47`, importação aberta pelo atalho sem `customers:edit` | verde, 66 de 66. Trava defensiva, como já registrado no achado 4 |
| I18: `CustomersPage.tsx:50`, o pedido de importação fica no histórico | 1 teste falha (o `data-state` do `LocationProbe`) |
| I20 e I21: resumo de Atendimentos com a carteira, e sem o erro | 1 teste falha em cada uma |
| O4, O5 e O6: na ficha, fechar, "Fechar" e "Consultar ficha" liberados durante a consulta | 1 teste falha em cada uma ("durante a consulta: nada fecha a janela…") |
| O9, O10 e O11: "Atualizar" sem reler a conferência, sem o aviso de falha ao reler, sem o erro do "Carregar mais" | 1 teste falha em cada uma |
| D1: `RecordsPage.tsx:27-31`, o dia volta a ser só o formato | 1 teste falha (`2026-02-30`) |
| D2: `RecordsPage.tsx:24`, o UUID volta à expressão sem versão e variante | 1 teste falha |
| D3: `RecordsPage.tsx:76`, `now = operations.dataUpdatedAt`, como era antes | verde (R2) |
| F1: `RecordsPage.test.tsx:98`, `typeCustomer` sem `vi.advanceTimersByTime(300)` | 2 testes falham: o debounce corre mesmo no relógio falso |
| F2: o mesmo, avançando 299 ms | 2 testes falham: o limite de 300 ms é o do código |

**Experimentos** (testes e scripts temporários na cópia, apagados no fim):

| Experimento | Resultado |
|---|---|
| E1: credenciais fictícias e `PUT` com `502` e depois com `400`, janela aberta. Conferidos: o cache de mutações e consultas, `state.variables`, `failureReason` e `error`, o `outerHTML` do documento, o `value`, o atributo `value` e o `defaultValue` dos campos, e os hooks das duas fibras do `CredentialsDialog` (a atual e a alternativa), lidas pelo `__reactFiber$` do formulário | nenhum dos dois valores aparece. `variables` é `undefined`, e o `ApiError` serializado traz só `status`, `code`, `details` e `requestId` |
| E1, durante o envio (resposta pendente) | cache e DOM limpos. Uma das fibras ainda guarda o `values` de antes do envio, porque o React mantém o desenho anterior até o próximo. Sai quando a resposta chega: é a mesma janela da requisição em andamento |
| E5: `onlineManager.setOnline(false)` antes de enviar | a mutação fica `pending` e `isPaused`, sem `PUT`, e "Cancelar" fica desabilitado. A referência guarda a credencial nas duas fibras. A tela é desmontada com o `QueryClientProvider` ainda montado, como numa navegação. Quando a rede volta, sai um `PUT` com `{"apiKey":"chave-ficticia","apiToken":"token-ficticio"}` (R1) |
| E5 com a C1 (código anterior ao commit) | o mesmo `PUT`, com a credencial também em `state.variables` e no cache: já existia antes do commit |
| E5 com `networkMode: 'always'` no `useMutation` | o `PUT` sai na hora, a referência é zerada e "Cancelar" volta. As 18 de Integrações continuam verdes |
| E8: a tela é desmontada com o `PUT` pendente, e depois a resposta chega | a mutação sai do cache (`getAll()` vazio) |
| E9: dois `submit` na mesma tarefa, sem desenho entre eles | o primeiro `PUT` leva a credencial, e o segundo leva o corpo vazio (`400`). A interface não chega a isso: o React desenha entre dois eventos do usuário, e o botão e os campos ficam desabilitados |
| E2 de novo: `isDay` e `UUID` de `RecordsPage.tsx:24-31` contra `z.iso.date()` e `z.uuid()` do Zod 4.6.7 da API | dias: 174.186 entradas, entre elas os anos 0000 a 0120, 1580 a 1610, 1900, 2000, 2100 e 9999, meses 00 a 13, dias 00 a 32 e formatos tortos, sem divergência. UUID: 520 entradas, com todas as versões e variantes em minúsculas e maiúsculas, e divergem só o nil e o máximo (nota R4) |
| E3 de novo, com relógio falso só para `Date`: (a) um chamado concluído e um atrasado antes da abertura da tela; (b) um prazo que vence entre a abertura e um "Atualizar" | (a) durante o "Buscando…", "Concluído \| Atendimento atrasado", certo; com a D3, "Aguardando atendimento \| Aguardando atendimento". (b) "Atendimento atrasado" depois do "Atualizar", "Aguardando atendimento" durante o "Buscando…" e de novo "Atendimento atrasado" quando a resposta chega (R2) |

As junções do `node_modules` foram desfeitas com `rmdir` antes de apagar a cópia, e o `node_modules` real continua intacto. No fim, `git status` mostra só as quatro alterações locais do mantenedor e este relatório, que continua não versionado.

### R1. Baixa: sem rede, a credencial fica na referência até a rede voltar, e o envio sai mesmo com a tela fechada

- **Onde:** `apps/web/src/modules/integrations/components/CredentialsDialog.tsx:29-35`. O `useMutation` não define `networkMode`, então vale o padrão `'online'`, nem em `src/app/query-client.ts`.
- **Defeito:**
  - o TanStack Query 5.108 só chama o `mutationFn` quando o `onlineManager` diz que há rede (`retryer.js`, `canStart`);
  - depois de um evento `offline` do navegador, o envio fica pausado antes do `mutationFn`. A referência não é lida nem zerada, e a credencial fica nela;
  - a mutação fica `pending`, então "Cancelar" e o fechamento continuam travados (`:92` e `:96`), e "Testando a conexão…" fica na tela sem prazo;
  - se a pessoa sai da tela, por exemplo com o "voltar" do navegador, a mutação continua no cache, porque mutação pendente não é coletada. Quando a rede volta, o `PUT` é enviado sem ninguém ver o resultado (E5).
- **Não é regressão:** antes do commit era igual, e a credencial ficava também em `state.variables` (E5 com C1). O commit tirou a credencial do cache, mas não da memória, nesse caminho.
- **Por que baixa:** pede queda de rede no momento do envio. A credencial fica só na memória da página, legível por código da própria página pela fibra do React. Quando é enviada, vai para a nossa API, que era o destino pedido.
- **Correção sugerida:**
  - `networkMode: 'always'` nesse `useMutation`. Sem rede, o `fetch` falha na hora com `NETWORK_ERROR`, a referência já foi zerada, o aviso aparece e "Cancelar" volta. Validado no E5;
  - um teste com `onlineManager.setOnline(false)`, que confere que o `PUT` sai na hora e que "Cancelar" fica habilitado depois da falha. Restaurar `setOnline(true)` no `afterEach`.

### R2. Baixa: a situação na troca de filtro foi corrigida em parte, e sem teste

- **Onde:** `apps/web/src/modules/operations/pages/RecordsPage.tsx:75-76`: `const [openedAt] = useState(() => Date.now())` e `const now = operations.dataUpdatedAt || openedAt`.
- **O que melhorou:** o caso do achado 2 (E3a). Um chamado concluído ou atrasado antes da abertura da tela mantém a situação durante o "Buscando…".
- **O que ficou:**
  - durante o "Buscando…", vale a hora em que a tela abriu, e não a da última leitura mostrada;
  - um prazo que venceu entre a abertura e a última leitura volta a "Aguardando atendimento" enquanto a lista anterior fica na tela (E3b). O mesmo vale para um encerramento nesse intervalo, que deixa de aparecer como "Concluído";
  - acontece com a tela aberta por bastante tempo e um "Atualizar" no meio. Como no achado 2, hoje não aparece por causa do RN-27.
- **Sem teste:** a mutação D3, que volta ao código anterior, deixa a suíte verde. O commit não traz o teste sugerido no achado 2.
- **Correção sugerida:**
  - usar a hora da última leitura com dados, não a da abertura. Por exemplo, um estado `lastRead` ajustado durante o desenho quando `dataUpdatedAt` for diferente de zero e mudar, e `now = operations.dataUpdatedAt || lastRead || openedAt`;
  - testes como o E3a e o E3b: relógio falso só para `Date`, resposta do filtro novo pendente (`deferred`) e os selos conferidos durante o "Buscando…".

### R3. Baixa: o `gcTime: 0` perdeu o teste, e a zeragem da referência não tem teste

- **`gcTime: 0` (C3):**
  - antes, sem ele, o teste "salvas" falhava (I2), porque as credenciais ficavam em `variables` até a coleta;
  - agora `variables` é `undefined`, e a asserção de `IntegrationsPage.test.tsx:245` não tem mais como falhar;
  - o comentário do componente (`CredentialsDialog.tsx:21-22`) ainda promete que "a mutação sai do cache ao fechar a janela". O que sobra no cache é só o `ApiError`, sem dado sensível, mas a promessa ficou sem guarda.
- **Zeragem da referência (C2):**
  - sem `pending.current = null` (`:32`), nenhum teste falha. A credencial ficaria na referência com a janela aberta depois de um `400` ou `502`, legível pela fibra do React. É o mesmo tipo de exposição do achado 1, num lugar que o `cacheText` não vê;
  - conferir isso exige ler os internos do React, como o E1 fez. Não vale um teste permanente: fica registrado.
- **Correção sugerida:** no teste do `502`, depois de "Cancelar" (`IntegrationsPage.test.tsx:220-221`), `await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0))`. Esse teste derruba a C3.

### Notas

- **R4. UUID nil e máximo:**
  - `z.uuid()` aceita `00000000-0000-0000-0000-000000000000` e `ffffffff-ffff-ffff-ffff-ffffffffffff`, e o `UUID` do front (`RecordsPage.tsx:24`) recusa os dois;
  - com um deles na URL, o front ignora o filtro e mostra tudo, e a API responderia a lista vazia. Nenhum dos dois caminhos dá `400`, e nenhum cliente tem esse id (`gen_random_uuid()`);
  - só o comentário "como a API aceita" fica um pouco largo. Pode ficar assim.
- **R5. Durante o envio:** enquanto a resposta não chega, o desenho anterior do React ainda guarda o que foi digitado, e sai quando a resposta chega (E1). É a mesma janela da requisição em andamento, e não pede mudança.

### Conferido sem achado

- **Onde a credencial poderia ficar depois do envio:**
  - **`ApiError`** (`src/api/errors.ts`): guarda `status`, `code`, `details` e `requestId`. Não guarda corpo nem requisição;
  - **`400` da API:** usa só as mensagens fixas de `auvo.schemas.ts:4-13`, que não repetem o valor;
  - **`502` da API:** a mensagem é da própria API, com `details: { resource, upstreamStatus }` (`auvo.client.ts:47`), sem texto do Auvo;
  - **`openapi-fetch` 0.17:** devolve `{ data | error, response }`, sem a `Request`, e não há middleware;
  - **`sessionFetch`:** a cópia para repetir (`retry`) só existe durante a chamada;
  - **cache:** sem `onMutate`, `context`, `meta` ou `mutationKey` na mutação, e sem `MutationCache` com callbacks no `query-client.ts`.
- **Corridas:**
  - **duplo envio:** barrado pelo `save.isPending` do `onSubmit` (`:49`), que o React atualiza antes do próximo evento, e pelos campos e o botão desabilitados (E9 só chega lá com dois eventos na mesma tarefa);
  - **envio durante o pendente:** impossível pela interface;
  - **desmontagem durante o pendente:** a mutação sai do cache quando a resposta chega (E8). O caso sem rede é o R1.
- **Testes novos fazem o que dizem:**
  - o `cacheText` (`IntegrationsPage.test.tsx:59-60`) serializa o `state` das mutações e o `data` das consultas, e derruba a C1 nos três pontos: `400` e `502` com a janela aberta, e durante o envio;
  - travas da ficha e da sincronização (O4 a O6, I4, I10, I13 e I14);
  - releituras entre os dois módulos (I11 e O9);
  - avisos de falha que mantêm a lista (O10, O11 e I21) e a carteira fora do resumo (I20);
  - o pedido de importação vale uma vez (I18), pelo `data-state` do `LocationProbe` (`src/test/render.tsx:24-31`). A mudança no auxiliar não afeta os outros testes, que leem só o texto;
  - a busca de cliente no relógio falso (F1 e F2). O `useRealTimers` do `finally` descarta só os temporizadores do React Query criados na janela falsa, sem efeito nos testes.
- **Datas e UUID da URL:** o `isDay` é equivalente a `z.iso.date()` em todo o intervalo testado. A comparação pelo `toISOString` pega tanto a data que o V8 "rola" (`2026-02-30` → 2 de março) quanto a inválida. O UUID confere com `z.uuid()`, salvo a R4. O teste novo (`RecordsPage.test.tsx:303`) derruba D1 e D2.
- **`useState(() => Date.now())`:** o inicializador preguiçoso roda uma vez por montagem, fora do desenho seguinte, e passa no lint de pureza. O que ficou é a R2.
- **`replacing` com erro ao ler a conexão** (`IntegrationsPage.tsx:167`): o aviso "A conexão nova substitui a atual só se passar no teste." aparece quando o estado é desconhecido. Isso tem teste (C4). Com dados anteriores e uma releitura com erro, `configured` já cobre. O botão continua "Configurar Auvo" nesse caso: é só texto, como na nota 9.

**Recomendação:** nenhum dos três achados bloqueia o PR. R1 e R3 estão na área sensível e são pequenos: uma opção no `useMutation`, um teste sem rede e uma linha no teste do `502`. Valem no mesmo commit, antes de abrir o PR. R2 cabe junto, ou pode ir para o `docs/TAREFAS-RESTANTES.md` com o RN-27, que é o que o deixa invisível hoje.
