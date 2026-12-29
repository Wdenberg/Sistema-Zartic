# Revisão independente: branch `feat/web-clientes` (F04, módulo `clientes`)

**Commit revisado:** HEAD `25c7c88`. Intervalo `origin/Developer..HEAD`, com quatro commits sobre a base `b51e7b9` (merge do PR #23):
- `464d5cf`: API simulada dos testes de módulo, agora compartilhada;
- `322100a`: Clientes em React em `/customers`;
- `3eade07`: remoção da tela legada;
- `25c7c88`: E2E.

Diff `git diff origin/Developer...HEAD`: 27 arquivos, +1828 −89. Tarefa: `docs/prompts/frontend/F04-migrar-chamadas-por-modulo.md` com `MÓDULO = clientes`. Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:** nenhum achado alto ou médio. A branch entrega o que a F04 pede para Clientes:
- **Tela e rotas:**
  - tela em React em `/customers`, num chunk carregado sob demanda (6,3 KiB gzip);
  - `/#/customers` redirecionado para `/customers`, e o menu apontando para lá.
- **Lista:**
  - paginada por cursor, com "Carregar mais";
  - busca e situação filtradas na API, com só a situação na URL.
- **Cadastro manual:** `400` vira erro de campo, com foco no primeiro campo recusado, e o botão fica travado enquanto salva.
- **Importação:**
  - CSV lido no navegador, com o mesmo resultado do `parseCsv` legado em todos os casos testados (experimento E2);
  - modelo para baixar e pré-visualização do Auvo liberada só com `customers:edit` e `integrations:edit`;
  - gravação em lotes de até 1000, como pede a especificação (`docs/spec/auvo-atendimentos.md`, RF-23). O erro aponta a linha do arquivo ou o ID do Auvo.
- **Legado:** o código de Clientes saiu do `internal.js` e o `parseCsv` saiu do `reporting.js`, sem referência pendurada.

A API, o deploy, a CI, as dependências e a especificação não mudam. Ficam quatro achados, todos baixos:
1. **Baixa:** com o Auvo sem clientes, "Importar 0 clientes" fica habilitado e diz "Importação concluída" sem chamar a API (experimento E1).
2. **Baixa, herdada do legado:** um CSV salvo em Windows-1252, o formato do "CSV (separado por vírgulas)" do Excel em português, chega com os acentos trocados por "�". As colunas com acento no cabeçalho são ignoradas ou recusadas (experimento E3).
3. **Baixa:** proteções da importação passam sem teste. São seis: fechar e cancelar enquanto grava, o botão travado durante a consulta ou a gravação, a releitura da lista depois de uma falha parcial, o link para Integrações só no `422` e o aviso de falha ao atualizar (mutações M1, M2, M3, M4b, M18 e M20).
4. **Baixa:** os testes da busca esperam o debounce real de 300 ms, sem relógio falso (ADR-013 §2.8).

Há também nove notas (5 a 13). Quatro são decisões do autor que convém levar ao mantenedor: o "Ver relatório" que saiu, a busca sem o ID do Auvo, as colunas extras do CSV e o `externalId`, e o cabeçalho com `id` e `auvo_id`.

**Comandos rodados**

O `typecheck`, o `lint`, o Vitest e os testes legados rodaram na pasta do repositório, em `25c7c88`, com as quatro alterações locais do mantenedor presentes. Elas não tocam o `src/` nem a configuração do Vitest: a de `vite.config.ts` muda uma linha, fora de `test`. Para separar o efeito do `core.js` do mantenedor, os testes legados rodaram de novo numa cópia limpa. Mutações, experimentos e build rodaram numa cópia de `apps/web` tirada por `git archive 25c7c88`, na pasta temporária da sessão e fora do repositório, com o `node_modules` ligado por junção.

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (em `apps/web`) | ok |
| `pnpm exec eslint .` | 2 erros, ambos em `apps/web/playwright-report/visual/*.ts`, que estão no `.gitignore`, ficaram de uma conferência visual e não são da branch (nota 12). Com `--ignore-pattern "playwright-report/**"`: ok, sem saída |
| `pnpm exec vitest run` | ok: 24 arquivos, 259 testes |
| `node --test tests/*.cjs tests/*.mjs` | ok: 10 de 10. Também 10 de 10 na cópia limpa (`git archive 25c7c88 apps/web/tests apps/web/public`), sem o `core.js` do mantenedor |
| `git diff --stat origin/Developer...HEAD -- apps/api deploy .github SPEC.md docs AGENTS.md DEVELOPER.md pnpm-lock.yaml apps/web/package.json apps/web/index.html` | vazio. API, deploy, CI, especificação, documentação normativa, dependências e `index.html` não mudam |
| Cópia limpa: Vitest de `src/modules/customers` e `src/app` | ok: 5 arquivos, 61 testes, várias vezes |
| Cópia limpa: `vite build` e `scripts/check-bundle.mjs` | ok: `CustomersModule` 6,3 KiB gzip; vendor 91,0 KiB (limite 100); carga inicial de `/customers` 108,0 KiB e de `/admin` 113,2 KiB (limite 150); legado ainda carregado 52,3 KiB (nota 11) |
| Mutação M1: em `ImportDialog.tsx:104`, fechar a janela sem conferir `run.isPending` | Vitest verde, 61 de 61 (achado 3) |
| Mutação M2: em `ImportDialog.tsx:108`, "Cancelar" sem `disabled={run.isPending}` | Vitest verde (achado 3) |
| Mutação M3: em `ImportDialog.tsx:114`, "Importar" habilitado durante a consulta e a gravação (`disabled={!pending}`) | Vitest verde (achado 3) |
| Mutação M4b: em `ImportDialog.tsx:62`, reler a lista só quando a importação dá certo | Vitest verde (achado 3) |
| Mutação M5: em `CustomersPage.tsx:34`, consulta ao Auvo só com `customers:edit` | 1 teste falha ("Auvo: botão só com edição em Clientes e em Integrações") |
| Mutação M6: em `import.ts:74`, sem somar a posição do lote | 2 testes falham |
| Mutação M7: em `ImportDialog.tsx:94`, linha pela posição na lista (`index + 2`) | 1 teste falha (o `400` com linha em branco no meio) |
| Mutação M8: em `CustomerFormDialog.tsx:50`, sem a trava de envio duplo | 1 teste falha |
| Mutação M9: em `api.ts:36`, `listCustomers` sem o `active` | 1 teste falha |
| Mutação M10: em `CustomersPage.tsx:39`, busca sem debounce | 1 teste falha |
| Mutação M11: em `CustomersPage.tsx:42`, sem `keepPreviousData` | 1 teste falha |
| Mutação M12: em `csv.ts:103`, origem sempre `csv` | 4 testes falham |
| Mutação M13: em `csv.ts:96`, limite de 1001 linhas | 1 teste falha |
| Mutação M14: em `ImportDialog.tsx:78`, limite de 3 MB | 1 teste falha |
| Mutação M15: em `CustomerFormDialog.tsx:45`, sem o foco no campo recusado | 1 teste falha |
| Mutação M16: em `ImportDialog.tsx:60`, sem `onDone` | 1 teste falha |
| Mutação M17: em `CustomerFormDialog.tsx:38`, cadastro sem invalidar a lista | 1 teste falha |
| Mutação M18: em `ImportDialog.tsx:148`, "Abrir Integrações" em qualquer erro da consulta, não só no `422` | Vitest verde (achado 3) |
| Mutação M19: em `ImportDialog.tsx:224`, sem o aviso do lote 1 já gravado | 1 teste falha |
| Mutação M20: em `CustomersPage.tsx:123`, sem o aviso de falha ao atualizar com a lista na tela | Vitest verde (achado 3) |
| Experimento E1 (teste temporário na cópia): pré-visualização do Auvo devolve `{ customers: [], count: 0 }` | "Importar 0 clientes" habilitado. O clique mostra "Importação concluída: 0 novos, 0 atualizados e 0 sem mudança." e as chamadas são só `GET /api/customers`, a pré-visualização e outro `GET /api/customers`, sem `POST /api/customers/import` (achado 1) |
| Experimento E2 (teste temporário na cópia): `parseCsv` de `origin/Developer:apps/web/public/legacy/reporting.js` contra `parseCustomersCsv` | 7 arquivos com o mesmo resultado (separadores, BOM, aspas, quebra dentro de aspas, apelidos com acento, `id_auvo`, `id` com `auvo_id`, linhas em branco) e 4 recusas iguais. A única diferença é a linha no erro: o legado diz "Linha 3", que é a posição na lista, e o novo diz "Linha 4", a linha do arquivo. O novo está certo |
| Experimento E3 (teste temporário na cópia): `auvo_id;nome;endereço` em Latin-1, decodificado em UTF-8 como faz o `File.text()` | nome "Condom�nio Fict�cio", sem `address`. Com `Código;Nome`, a leitura recusa: "Inclua as colunas id (ou auvo_id) e nome." (achado 2) |

As mutações foram restauradas pelo próprio script, arquivo a arquivo. Os experimentos saíram da cópia, a junção do `node_modules` foi desfeita antes de apagar a cópia (o `node_modules` real continua intacto), e a cópia foi apagada. No fim, `git status` mostra só as quatro alterações locais do mantenedor, que esta revisão não tocou nem revisou.

## Achados

### 1. Baixa: com o Auvo sem clientes, "Importar 0 clientes" fica habilitado e diz que a importação foi concluída

- **Onde:**
  - `apps/web/src/modules/customers/components/ImportDialog.tsx:55`: a pré-visualização vira `pending` mesmo com a lista vazia;
  - `ImportDialog.tsx:114`: o botão só confere `!pending || busy`;
  - `apps/web/src/modules/customers/import.ts:34-48`: com 0 clientes, `batches = 0`, o laço não roda e a função devolve `{ created: 0, updated: 0, total: 0 }`.
- **Defeito:** quando o Auvo devolve `{ customers: [], count: 0 }`, a janela mostra "0 clientes no Auvo", uma tabela vazia e o botão "Importar 0 clientes" habilitado. O clique fecha a janela com "Importação concluída: 0 novos, 0 atualizados e 0 sem mudança.", sem nenhuma chamada de importação (experimento E1). No legado, o botão ficava desabilitado com a lista vazia (`import-confirm`, `disabled=!cs.length`), e o `confirm-import` saía sem fazer nada.
- **Cenário:** a conta do Auvo tem credencial válida e ainda não tem clientes, ou a consulta volta vazia. A pessoa clica e lê "Importação concluída", sem ter importado nada. Não grava nada e não perde dado, mas a tela afirma algo falso.
- **Correção sugerida:**
  - com `pending.customers.length === 0`, desabilitar "Importar" e mostrar "Nenhum cliente encontrado no Auvo.";
  - ou fazer `importInBatches` recusar a lista vazia;
  - teste com a pré-visualização vazia.

### 2. Baixa, herdada do legado: um CSV em Windows-1252 chega com os acentos trocados por "�", e colunas com acento no cabeçalho somem

- **Onde:** `ImportDialog.tsx:80` (`parseCustomersCsv(await file.text())`) e `csv.ts:27-33` (o `fold` dos cabeçalhos).
- **Defeito:**
  - `File.text()` sempre decodifica em UTF-8. O Excel em português salva "CSV (separado por vírgulas)" na página de código do Windows (1252), sem BOM. Só a opção "CSV UTF-8" sai em UTF-8.
  - Num arquivo assim, cada letra acentuada vira "�". O `fold` apaga o "�", e o cabeçalho deixa de bater com os apelidos:
    - "Endereço" vira `endereo`, e a coluna é ignorada sem aviso;
    - "Código" vira `cdigo`, e o arquivo é recusado com "Inclua as colunas id (ou auvo_id) e nome.";
    - "Razão Social" vira `razosocial`.
  - Os nomes entram como "Condom�nio" (experimento E3).
- **Cenário:** a pessoa baixa o modelo, que vai em UTF-8 com BOM, preenche no Excel e salva com "Salvar". Ou exporta a planilha da carteira. A conferência mostra os nomes com "�", mas, numa lista de centenas de clientes, isso passa. A importação grava os nomes errados, e eles vão para os relatórios mensais enviados aos clientes.
- **Por que baixa:** o legado faz exatamente o mesmo (`internal.js` em `origin/Developer`, ouvinte do `customer-file`: `R.parseCsv(await file.text())`), então não é regressão. Mas o leitor foi reescrito nesta branch, e a correção é pequena.
- **Correção sugerida:**
  - ler os bytes (`file.arrayBuffer()`) e tentar `new TextDecoder('utf-8', { fatal: true })`;
  - se falhar, decodificar em `windows-1252`, ou recusar com "Salve o arquivo como CSV UTF-8";
  - teste com bytes Latin-1.

### 3. Baixa: proteções da importação passam sem teste

Mutações que deixam a suíte verde (61 de 61):
- **M1 e M2, fechar durante a gravação:**
  - `ImportDialog.tsx:103-105` impede que Esc, "Fechar janela" e o clique fora fechem a janela enquanto os lotes gravam;
  - `:108` desabilita "Cancelar";
  - sem as duas proteções, a janela fecha no meio. Os lotes seguintes continuam, e a pessoa não vê o resultado nem a falha parcial.
- **M3, botão travado durante a consulta ou a gravação (`:114`):**
  - sem a trava, um clique duplo em "Importar" dispara duas sequências de lotes ao mesmo tempo;
  - não duplica clientes (é upsert), mas o resumo sai errado, com a segunda sequência contando tudo como "sem mudança".
- **M4b, releitura depois de falha parcial:**
  - `:62` invalida a lista também na falha, porque os lotes anteriores podem ter sido gravados;
  - o único teste de falha parcial (`CustomersPage.test.tsx:443-473`) não confere a releitura.
- **M18, "Abrir Integrações" só no `422`:**
  - o link (`:148`) só aparece no `UNPROCESSABLE` (credencial ausente);
  - nenhum teste confere que ele não aparece num `502` ou `503`.
- **M20, aviso de falha ao atualizar:**
  - `CustomersPage.tsx:123` mostra o erro de "Atualizar" sem tirar a lista da tela;
  - o teste de erro só cobre a primeira carga e a página seguinte.

**Testes sugeridos:**
- com a importação pendente (`deferred`), Esc e "Fechar janela" mantêm a janela e "Cancelar" está desabilitado;
- dois cliques em "Importar" geram um único `POST`;
- depois da falha no lote 2, um novo `GET /api/customers`;
- um `502` da pré-visualização sem o link;
- "Atualizar" com `500` mostra o aviso e mantém as linhas.

### 4. Baixa: os testes da busca esperam o debounce real de 300 ms

- **Onde:**
  - `apps/web/src/lib/use-debounced-value.ts:7`: `setTimeout` de 300 ms;
  - `CustomersPage.test.tsx:132-151`: busca com `waitFor`/`findByText`, cujo limite padrão é 1000 ms, sobre esse temporizador real;
  - o cenário de cadastro e o de situação não dependem do debounce.
- **Regra:** o ADR-013 §2.8 pede os testes "sem `sleep` e sem horário real (relógio falso do Vitest e do Playwright)", como o `AGENTS.md` §5. Esperar um temporizador real de 300 ms dentro de um limite de 1 s é, na prática, uma espera fixa.
- **Cenário:** numa máquina carregada (CI, ou esta, com pouca RAM), debounce, renderização e resposta simulada passam de 1 s, e o teste falha sem defeito no código. Nas mais de vinte rodadas desta revisão, contando as mutações, ele só falhou quando a mutação mexia na própria busca (M10 e M11). O risco é de instabilidade, não de defeito.
- **Correção sugerida:** `vi.useFakeTimers({ shouldAdvanceTime: true })` no teste da busca e `vi.advanceTimersByTime(300)` depois de digitar. Ou receber o atraso por parâmetro, com 0 no teste e um teste do próprio hook com relógio falso.

## Notas

### 5. "Ver relatório" saiu da lista: levar ao mantenedor

- No legado, cada linha tinha a coluna "Prestação de contas" com o botão "Ver relatório" (`client-report`: `selectedCustomer=id; location.hash='/reports'`), que abria o relatório mensal já no cliente.
- A tela nova não tem o botão (`CustomerTable.tsx`). Os relatórios ainda são legados e guardam o cliente escolhido só na memória do `internal.js`, então o React não tem como abrir o relatório já no cliente. Tirar o botão foi coerente.
- É uma perda de atalho que não está na documentação. Sugestão: registrar no `docs/TAREFAS-RESTANTES.md` para a F04 de `relatorios`. Um link `/reports?customerId=<uuid>` caberia na URL, porque UUID não identifica pessoa (ADR-013 §2.5).

### 6. Busca só por nome e documento: certo pela especificação; levar ao mantenedor

- O legado filtrava no cliente por nome, documento, ID de origem, cidade e contato (`customersResults()` em `origin/Developer`). A tela nova manda `q` à API, que busca nome e documento, este também só pelos dígitos (RF-20; `customers.repository.ts:104-112`).
- Está de acordo com o RF-20 e com o ADR-013 §2.5: os filtros vão para a API, nunca aplicados no cliente sobre a base. Mas buscar pelo ID do Auvo, que é o que a equipe vê no Auvo, deixou de ser possível.
- Se o mantenedor quiser essa busca, ela é uma mudança da API e do RF-20 (`q` também em `source_id`), numa tarefa própria, com a especificação atualizada.

### 7. Colunas extras do CSV e `attributes.externalId`: levar ao mantenedor

- O leitor ignora colunas fora dos apelidos, como o legado (E2). A especificação diz que `attributes` guarda "o que não tem coluna própria (ex.: colunas extras do CSV, `externalId` do Auvo)" (`docs/spec/clientes.md`, "Campos e limites"). É um exemplo do que o campo comporta, não uma obrigação do front.
- **Consequência que vale registrar:**
  - um cliente importado pela pré-visualização do Auvo tem `attributes = { externalId }` (`auvo.customers.ts:38-44`);
  - se a mesma carteira for reimportada por CSV com `auvo_id` (origem `auvo`), o item vai sem `attributes`, e a API substitui o campo (`customers.repository.ts:154`). O `externalId` some, e o cliente conta como "atualizado" (`:96` e `:158`);
  - hoje nada lê o `externalId`. Busquei em `apps/api/src`: ele só aparece na normalização do Auvo e na conversão do D1. Então não há efeito funcional agora.
- **Decisão para o mantenedor:**
  - levar as colunas extras para `attributes`, com limite de 20 chaves (≤ 60) e valores de até 250;
  - ou deixar claro na especificação que o CSV não preserva `attributes`.

### 8. CSV com a coluna `auvo_id` entra como origem `auvo`: aceitável; o cabeçalho ambíguo herda um risco do legado

- A origem `auvo` para CSV com `auvo_id`/`id_auvo` é a regra do legado (E2), e a tela avisa: "O arquivo tem a coluna auvo_id: os clientes entram com origem Auvo." Concordo.
- **Herdado (E2):** com `id` e `auvo_id` no mesmo cabeçalho, o ID sai da primeira coluna da ordem do arquivo, a `id`, e a origem é `auvo` (`csv.ts:99-103`). Um arquivo `id;auvo_id;nome` grava IDs internos como se fossem do Auvo. Preferir `auvo_id`/`id_auvo` quando existirem evita isso. É pequeno e pode ir junto do achado 2.

### 9. Escolher de novo o mesmo arquivo (não conferido no navegador)

- `ImportDialog.tsx:166` não limpa o `value` do `<input type="file">`. No Chromium, escolher de novo o mesmo arquivo não dispara `change`.
- Depois de um erro do leitor ou de um `400`, quem corrige o arquivo e o escolhe de novo não vê nada mudar, e "Importar" reenvia o conteúdo antigo.
- O legado era igual. Não reproduzi no navegador. `event.target.value = ''` depois da leitura resolve, e o nome já fica em `pending.fileName`.

### 10. O botão do Auvo na tela legada de Integrações virou link para Clientes

- `internal.js:53`: "Consultar clientes Auvo", que chamava a pré-visualização, virou o link "Importar clientes do Auvo" para `#/customers`, que o React leva a `/customers`.
- **Escopo correto:**
  - o link só aparece com `customers:edit` e `integrations:edit`, como a rota (`auvo.routes.ts:55`);
  - o `applyPermissions()` ainda o remove sem `customers:view`.
- **Custo:** a pessoa ainda precisa clicar em "Importar clientes" e "Consultar clientes do Auvo", e o rótulo promete um pouco mais do que faz. Aceitável até a F04 de `atendimentos-integracoes`.
- **Instante do legado:**
  - os links `#/customers` que sobram no legado (o card "Clientes" da visão geral, `internal.js:32`; "Ir para clientes" nos relatórios; o `firstPageLink()`) passam pelo mesmo redirecionamento;
  - como na nota 10 da revisão da Administração, o `route()` do legado pode desenhar a primeira área liberada por um instante, até o React trocar a tela;
  - não medi.

### 11. Orçamento de bundle

- Chunk `CustomersModule`: 6,3 KiB gzip. Carga inicial de `/customers`: 108,0 KiB, abaixo dos 150. Vendor: 91,0 KiB, sem biblioteca nova.
- O legado ainda carregado caiu para 52,3 KiB. A Administração tinha medido 55,2 KiB.
- Clientes vive no `internal.js`, e o limite de +15% da F06 compara o grupo inteiro quando o último módulo dele migrar (ADR-013 §2.12). Vale pôr os números na descrição do PR.

### 12. `pnpm lint` falha na pasta do mantenedor por arquivos ignorados

- `apps/web/playwright-report/visual/visual.spec.ts` e `playwright.visual.config.ts` estão no `.gitignore` (`/playwright-report/`). Ficaram de uma conferência visual e não são da branch.
- O ESLint em configuração *flat* não lê o `.gitignore`, então `eslint .` tenta analisá-los e falha com 2 erros de *parsing*. Na CI, que parte de um checkout limpo, não acontece.
- Basta apagar a pasta, ou acrescentar `playwright-report/` aos `ignores` do `eslint.config.js`, numa tarefa à parte.

### 13. Pequenos detalhes

- **README:** o `apps/web/README.md` descreve `src/lib/` como "funções puras (datas no fuso da empresa)", mas agora a pasta tem um hook (`use-debounced-value.ts`) e uma função com efeito no DOM (`download.ts`).
- **Mensagem da falha parcial:** "Corrija e importe de novo" (`ImportDialog.tsx:227`) faz sentido num `400`. Numa falha de rede ou `5xx` no lote 2 da importação do Auvo, não há o que corrigir. "Tente de novo: quem já foi gravado não se repete" serve aos dois casos.

## Conferido sem achado

- **409 N/A:**
  - `customers.routes.ts` só tem `GET ''`, `POST ''` e `POST '/import'`. Não há edição de cliente na API, e nenhuma escrita do módulo usa `revision`;
  - o `409` não se aplica, como o autor declarou (`CustomersPage.test.tsx:14`).
- **Segurança e privacidade:**
  - nenhum `innerHTML`, `dangerouslySetInnerHTML`, `console.*`, `any`, `@ts-*`, `eslint-disable`, `TODO`, `localStorage` ou `fetch` fora de `src/api/` nas linhas novas;
  - o teste "só texto" usa `<img src=x onerror=…>` no nome e confere que nenhuma `<img>` aparece.
- **URL:**
  - só `?active=true|false` (ADR-013 §2.5);
  - a busca fica no estado do componente (`CustomersPage.tsx:38`), e o teste confere que a URL continua `/customers`;
  - nome, documento e conteúdo do CSV nunca vão para a URL. O modelo CSV é texto fixo fictício, baixado por `blob:`.
- **Escopos:**
  - `/customers` exige `customers:view` (`ModuleRoute`; sem ele, "Área sem permissão" e nenhuma chamada a `/api/customers`, também no E2E);
  - "Novo cliente" e "Importar clientes" exigem `customers:edit`;
  - "Consultar clientes do Auvo" exige também `integrations:edit` (M5);
  - "Abrir Integrações" só aparece com `integrations:view`.
- **`403`:** a mensagem da API aparece no formulário sem encerrar a sessão (Vitest, `ended` não chamado). Cadastro, importação e pré-visualização forçados voltam `403 FORBIDDEN` com "Você não tem permissão para esta operação." (E2E).
- **Auvo:** o front só chama a nossa API (`POST /api/integrations/auvo/customers-preview`, sem corpo nem `Content-Type`), que lê o Auvo. Nada é escrito no Auvo, e o E2E testa o `422` sem credencial, antes de qualquer chamada externa.
- **Contrato:**
  - `api.ts` usa os tipos gerados (`Customer`, `CustomerList`, `CreateCustomerRequest`, `ImportCustomerItem`, `ImportCustomersResult`, `AuvoCustomersPreview`);
  - limites do formulário iguais aos da API (`customers.schemas.ts:5`): nome 250, documento 30, demais 250 e busca 120;
  - o `fieldErrors()` trata `body.<campo>` e `body.customers.<i>.<campo>`, este pelo `importIssues` (M6, M7);
  - o `400` de IDs repetidos não chega a acontecer: o leitor recusa antes, e a pré-visualização já recusa IDs repetidos (`auvo.service.ts:78-80`).
- **Lista e cache:**
  - `useInfiniteQuery` com `nextCursor`, `keepPreviousData` na troca de filtro (M11) e debounce (M10);
  - chaves `['customers', 'list', { q, active }]`; cadastro e importação invalidam o prefixo `['customers']` (M17, e a importação em `onSettled`);
  - falha na primeira carga: `ErrorState` com "Tentar novamente". Na página seguinte, o aviso fica no "Carregar mais", e a lista continua.
- **Cadastro:** só os campos preenchidos vão no corpo; o botão fica travado enquanto salva (M8); o `400` vai para o campo, com foco nele (M15) e o texto mantido.
- **Leitura do CSV:**
  - mesma saída do `parseCsv` legado (E2), sem os campos vazios, que a API trata como "sem valor";
  - linha do arquivo correta com linhas em branco e quebra dentro de aspas;
  - limites de 1,5 MB e 1000 linhas iguais aos do legado (M13, M14). A importação fica abaixo dos 4 MiB da rota.
- **Lotes:** até 1000 por chamada, em sequência; na falha, o lote, a posição e o que já foi gravado (M6, M16, M19). Está na especificação (`auvo-atendimentos.md`, RF-23: "O front importa em lotes de até 1000").
- **Remoção do legado:**
  - não restam no `internal.js` nem `customerQuery`, `pendingImport`, `showImport`, `importPreview`, `showNewCustomer`, `customersPage`, `customersResults`, `init`, `customer-form`, `customer-file`, `customer-search`, `auvo-preview`, `confirm-import`, `import-confirm`, `import-results`, `csv-model`, `new-customer` e `client-report`;
  - `R.parseCsv` não é chamado em `public/legacy/`, `tests/` nem `src/`;
  - o `route()` e o `loadReal()` não tratam mais `customers`. O que sobra (`firstPage()`, `applyPermissions()`, links `#/customers`) só gera ou remove links, que o app redireciona;
  - os dados fictícios de demonstração (`demo()`) continuam porque Atendimentos e Relatórios ainda os usam (ADR-013 §2.13, item "Restos do legado" do `TAREFAS-RESTANTES.md`);
  - o CSS que a tela usa (`.client-table`, `.name-logo`, `.client-preview`, `.import-summary`) continua em uso; `.result-count` ainda é usado pelo `internal.js`.
- **Testes legados:**
  - `tests/legacy-session.mjs` passou de `customers` para `records` e confere que as funções removidas não existem mais. A checagem prova algo, porque as funções de topo do script são globais no contexto do `vm` (o `can()` é lido do mesmo jeito);
  - `tests/reporting.cjs` perdeu só as asserções do `parseCsv`, agora cobertas por `csv.test.ts` e pela paridade E2.
- **Rotas:**
  - o caso `/#/customers` → `/customers` (`CustomersPage.test.tsx:216-222`) usa `home:view`, então sem o redirecionamento a tela seria o legado, e o teste falharia. Não repete a nota 12 da revisão da Administração;
  - o `Shell.test.tsx` trocou o exemplo de módulo não migrado para `records`;
  - o `auth.spec.ts` confere o `next=/#/customers` levando a `/customers`.
- **E2E (lido, não rodado):**
  - cobre, com dados fictícios: cadastro com `400` real e foco; modelo baixado; importação de 55 clientes por CSV com `auvo_id`; reimportação com "0 novos, 1 atualizado e 1 sem mudança" (conferi que E2E-003 muda e E2E-004 fica igual); 50 por página e "Carregar mais"; busca pelos dígitos do documento; situação na URL; vazio; `422` do Auvo com o link; favorito antigo; consulta sem ações e `403` forçado; e quem não tem `customers:view`;
  - `retries: 0` e `workers: 1`, sem `sleep`;
  - o autor relata 15 de 15.
- **Acessibilidade básica:**
  - rótulos na busca (texto só para leitor de tela), na situação, nos campos e no arquivo;
  - `caption` nas tabelas e `scope="col"`;
  - `role="status"` em "Buscando…", no carregamento, na gravação e no aviso de sucesso, e `role="alert"` nos erros;
  - `aria-invalid` e `aria-describedby` no cadastro;
  - o `Dialog` devolve o foco a quem abriu (correção da Administração).

## Qualidade dos testes

- **O que o prompt da F04 pede está coberto:**
  - Playwright do fluxo principal (cadastro, importação, reimportação, filtros, paginação e Auvo sem credencial);
  - `403`: ações ocultas sem `customers:edit` e chamadas forçadas com a mensagem certa;
  - componente: carregando, vazio (com e sem edição, com e sem filtro), erro com nova tentativa e `400` no campo (cadastro e importação);
  - `409`: não se aplica, porque não há edição na API.
- **Mutações que quebram a suíte:** M5 a M17, M19.
- **Lacunas:**
  - as proteções do achado 3 (M1, M2, M3, M4b, M18, M20);
  - a pré-visualização vazia (achado 1);
  - CSV que não está em UTF-8 (achado 2).
- **Dependência de tempo:** os testes da busca esperam um temporizador real de 300 ms (achado 4). O resto usa datas fixas, API simulada no `fetch` e nenhuma rede.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ typecheck do front sem erros. O da API não foi rodado: a API não mudou.
- ✅ lint do front sem erros no código da branch. Na pasta do mantenedor, `eslint .` falha só em arquivos ignorados pelo git que não são da branch (nota 12).
- ✅ testes do front verdes (Vitest 259 de 259; `node --test` 10 de 10, também na cópia limpa). E2E não rodado nesta revisão (ver "Fora da revisão").
- ✅ sem `console.log`, `any` ou `TODO` no código novo.

**Segurança**
- N/A `config.access`: nenhuma rota de API nova ou alterada. No front, `/customers` exige `customers:view`, cadastro e importação exigem `customers:edit`, e a consulta ao Auvo exige `customers:edit` e `integrations:edit`, como as rotas.
- N/A `organization_id`: nenhuma consulta nova.
- ✅ nenhum segredo nem dado pessoal em resposta, log, URL ou teste. O conteúdo do CSV fica só em memória, a busca fica fora da URL, e os testes usam nomes fictícios, `*.invalid` e documentos inventados.
- ✅ entradas com limite no front iguais aos da API (nome 250, documento 30, demais 250, busca 120, arquivo 1,5 MB e 1000 linhas). A validação de fato é da API.

**Banco**
- N/A migration, nomes e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: a API não mudou. O front usa os tipos gerados do OpenAPI.
- ✅ especificação: nenhum requisito, regra ou contrato mudou (a importação em lotes já está no RF-23), então não cabe fragmento. As decisões das notas 5 a 8 são para o mantenedor decidir. Se alguma mudar o RF-20 ou o uso de `attributes`, a especificação muda na tarefa que fizer isso.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

**Operação**
- N/A auditoria: o front não audita. Cadastro e importação já são auditados pela API (`customer.created`, `customer.imported`).
- N/A logs e métricas: nenhuma integração externa nova. A pré-visualização do Auvo já existe na API.
- ✅ cache: nenhum cache de servidor. No React Query, as chaves e a invalidação por prefixo seguem o ADR-013 §2.5.

## Fora da revisão

- **E2E:** não rodado, por instrução (precisa de Docker e de portas que o mantenedor usa). Foi julgado pela leitura do `e2e/customers.spec.ts` e do `e2e/auth.spec.ts`, e o autor relata 15 de 15.
- **Suíte da API:** não rodada, por instrução (máquina com pouca RAM). A API não mudou.
- **Navegador real:** sem conferência visual nem teste em Chromium, Firefox ou WebKit. Os comportamentos de navegador das notas 9 e 10 não foram reproduzidos.
- **Alterações locais do mantenedor:** não foram revisadas nem tocadas: `apps/web/public/legacy/core.js`, `apps/web/public/questionarios/financeiro.html`, `apps/web/public/questionarios/index.html` e `apps/web/vite.config.ts`.
- **Relatório de entrega do autor:** não está no repositório nesta branch, e não foi conferido.
- **CI no GitHub e proxy (Caddy):** `/customers` já está nas rotas do proxy (`MODULE_IDS`). Não conferi o teste `caddy-routes`, que não mudou.

**Recomendação:** pode seguir para o PR. Os achados 1 a 4 são baixos e cabem num commit nesta branch: desabilitar a importação vazia, decodificar o CSV com reserva para Windows-1252, os testes do achado 3 e o relógio falso na busca. As notas 5 a 8 são decisões do mantenedor e, se ele aceitar como estão, vão para o `docs/TAREFAS-RESTANTES.md` depois do merge, junto com a marcação da F04 de Clientes.

## Resposta do autor

Correções no commit `e28101f`, depois do commit revisado. Ele não toca área sensível (autenticação, autorização, criptografia, sessão, cliente HTTP, migrations ou dados de produção), então não precisa de nova revisão (`DEVELOPER.md` §7.3).

**Achados**
1. **Corrigido.**
   - Com a pré-visualização vazia, a janela mostra "Nenhum cliente encontrado no Auvo: não há o que importar." no lugar da tabela;
   - o botão volta a "Importar clientes", desabilitado;
   - teste: "Auvo sem clientes: avisa e não oferece importar", que confere que nenhum `POST /api/customers/import` sai.
2. **Corrigido.**
   - `decodeCsv()` em `csv.ts` lê os bytes do arquivo (`file.arrayBuffer()`). Tenta UTF-8 com `fatal: true` e, se os bytes não forem UTF-8 válido, decodifica em Windows-1252;
   - escolhi a reserva em vez de recusar, porque o "CSV" que o Excel em português salva por padrão é esse;
   - testes: o `decodeCsv` com UTF-8, BOM, Latin-1 e o byte `0x80` ("€", que separa o Windows-1252 do ISO-8859-1); e, na tela, um arquivo em Windows-1252 com "Código;Razão Social;Endereço" chega à API com os acentos certos.
3. **Corrigido.** Testes novos em `CustomersPage.test.tsx`:
   - com a importação pendente, Esc e "Fechar janela" mantêm a janela, "Cancelar" e "Importar" ficam desabilitados, e o segundo clique não gera outro `POST` (M1, M2, M3);
   - falha `500` no lote 2: a lista é relida (M4b, conferido com a mutação que tira o `onSettled`);
   - `502` da pré-visualização: a mensagem, sem "Abrir Integrações" (M18);
   - "Atualizar" com `500`: o aviso aparece e a linha continua na tela (M20).
4. **Corrigido.**
   - O teste da busca digita e passa os 300 ms num relógio falso (`vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })`), só nesse trecho; o resto do teste volta ao relógio normal;
   - `src/lib/use-debounced-value.test.ts` testa o hook com relógio falso: nada em 299 ms, recomeço a cada mudança, valor novo em 300 ms.

**Notas**
- **5, 6 e 7:** ficam para o mantenedor, no relatório de entrega da F04 e na descrição do PR. Nenhuma muda o código desta branch.
- **8: corrigido.** A coluna sai pela ordem dos apelidos, não pela ordem do arquivo. Com `id` e `auvo_id`, o ID vem do `auvo_id` (teste nas duas ordens).
- **9: corrigido.** O campo do arquivo é limpo a cada escolha, e o nome continua na conferência.
- **10: mudou.** Ao conferir a tela legada de Integrações no navegador, achei um defeito meu que a revisão não pegou:
  - o botão "Importar por arquivo CSV" usava a ação `import`, que saiu com o código de Clientes. Ele aparecia para todos e não fazia nada;
  - os dois botões viraram um só link, "Importar clientes", para `#/customers`, com `customers:edit`. A consulta ao Auvo continua exigindo também `integrations:edit`, dentro da tela de Clientes;
  - `a.button` deixou de ficar sublinhado no CSS;
  - o teste legado agora falha se uma ação de Clientes removida ainda aparecer num `data-action` do `internal.js`. Conferi que ele falharia no commit revisado.
- **12: resolvido.** A pasta `playwright-report/visual/` foi apagada.
- **13: corrigido.**
  - o README descreve `src/lib/` como "utilitários sem regra de módulo";
  - a falha parcial diz "Corrija e importe de novo" quando a API apontou linhas, e "Tente de novo" nos outros casos.

**Conferência depois das correções**
- `typecheck` e `eslint .`: sem erros.
- Vitest: 25 arquivos, 268 testes. Testes legados: 10 de 10.
- Build e `bundle:check`: `CustomersModule` 6,4 KiB, vendor 91,0 KiB, carga inicial de `/customers` 108,1 KiB.
- E2E com banco descartável: 15 de 15.
- Mutações: as seis do achado 3, mais a importação vazia, a reserva Windows-1252 (com Latin-1 no lugar), a ordem dos apelidos, a mensagem da falha parcial e o debounce em 0. Todas derrubam pelo menos um teste.
- Navegador (Chromium, 1440 px): o link "Importar clientes" na tela legada de Integrações sem sublinhado, sem o botão antigo e levando a `/customers`.
