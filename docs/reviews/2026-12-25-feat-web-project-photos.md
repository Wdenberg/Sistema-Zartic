# Revisão independente: branch `feat/web-project-photos` (F12)

**Commit revisado:** `f697cd5` ("chore(web): set the bundle baseline of the photos screen"). Diff `git diff origin/Developer...HEAD`: 2 commits, 30 arquivos, só front e documentação.

**Área sensível:** sessão e cookies do front (`DEVELOPER.md` §7.3, item 4): `session-fetch.ts`, `client.ts` e o novo `xhr-upload.ts`.

**Sessão:** nova, sem o histórico da conversa que escreveu o código.

## Resultado

- **Nenhum achado de gravidade alta.** Não achei vazamento de credencial, envio para outra origem nem perda da renovação da sessão no envio por XHR.
- **Dois achados médios, a corrigir antes do PR:** a nova tentativa automática pode gravar a foto duas vezes, e a foto gravada depois do cancelamento não aparece na tela.
- **Cinco achados baixos:** saída automática que esconde falhas, 403 de CSRF numa janela curta, sessão encerrada com fila, cache de projeto que não é relido, e foto removida que volta à tela.
- Quatro notas, sem ação obrigatória.

Todos os achados foram reproduzidos no navegador, contra a API real do E2E. Onde a sonda atrasou uma resposta ou alargou uma janela, isso está dito.

## Achados

### 1. Resposta perdida: a nova tentativa grava a foto de novo (média)

**Onde:** `apps/web/src/modules/projects/photos/queue.ts:47` (`canRetry`) e `:143`.

`NETWORK_ERROR`, 502 e 504 não dizem se a API gravou a foto. A fila reenvia de qualquer modo, e o `POST` não é idempotente.

**Cenário:** o arquivo chega inteiro, a API grava, e o Wi-Fi cai antes da resposta. Um segundo depois, a fila envia de novo. Na rede local, boa parte da espera é o tratamento da foto, justamente a parte exposta.

**Reproduzido** (Chromium e Firefox; a sonda deixou a API responder e cortou a resposta): um arquivo escolhido, a tela diz "1 foto enviada." e o título "2 de 200 fotos". A API tem `unica.png` duas vezes. Com respostas perdidas em seguida, podem ser até quatro cópias. No WebKit não se repetiu; não investiguei se foi limite da sonda.

**Sugestão:** depois de falha sem resposta conclusiva, reler o projeto antes de reenviar e procurar uma foto nova que corresponda à enviada. Nome e tamanho não bastam sozinhos, porque a API troca a extensão e regrava o arquivo. O caminho mais seguro é uma chave de idempotência por envio, mas isso muda o contrato da API e é decisão do mantenedor. No mínimo, registrar o limite na especificação e avisar na tela.

### 2. Foto gravada depois do cancelamento fica fora da tela (média)

**Onde:** `apps/web/src/modules/projects/photos/PhotosPage.tsx:51-55` e `:76`; `queue.ts:122`.

O comentário promete que "um envio cancelado tarde demais" aparece. A releitura (`findLate`) sai logo depois do `abort`, enquanto a API ainda trata a foto, e volta sem ela. Nada relê depois.

**a) Cancelar em "Preparando a foto…"** Com um PNG de 9 MB, 5 s depois: tela "0 de 200 fotos", API com `tarde.png`. **Reproduzido nos três navegadores**, sem atraso artificial.

**b) Sair e voltar.** Sair com o envio em "Preparando", confirmar, esperar 5 s em `/projects/{id}` e clicar em Próxima: tela "0 de 200 fotos", API com `saiu.png`. O cache do projeto (`staleTime: Infinity`) é reaproveitado, e a página não relê. **Reproduzido no Firefox e no WebKit.** No Chromium a sonda não concluiu: o envio terminou antes do clique.

**Efeito:** a pessoa acha que cancelou, a foto fica no projeto e ocupa vaga. Quem reenvia cria uma cópia. A foto só aparece ao recarregar a página ou no fim de outro lote.

**Sugestão:** quando o cancelamento ocorrer com o corpo já enviado (`progress` em 1), não abortar: esperar a resposta e apagar a foto, ou mostrá-la. Na abertura da tela de fotos, reler o projeto.

### 3. A saída automática esconde as fotos que falharam (baixa)

**Onde:** `apps/web/src/components/LeaveGuard.tsx:46-48`, com `PhotosPage.tsx:77`.

`pending` não conta as que falharam. Se as últimas falham com a janela "Parar o envio?" aberta, `when` vira `false` e a navegação segue, como se tudo tivesse sido enviado.

**Reproduzido** nos três navegadores (duas fotos presas pela sonda, janela aberta, respostas 422): a tela foi para o projeto, sem janela e sem mensagem, e a API ficou sem nenhuma das duas.

**Sugestão:** seguir sozinho só se nada falhou. Com falha, fechar a janela e ficar na tela.

### 4. CSRF calculado antes de ler o corpo: 403 se o cookie mudar no meio (baixa)

**Onde:** `apps/web/src/api/session-fetch.ts:86` e `:93`; `apps/web/src/api/xhr-upload.ts:10`.

O `send` copia o cookie CSRF para o cabeçalho e só depois o transporte faz `await request.blob()`. O navegador junta os cookies no `xhr.send`. Se outra aba, ou outra chamada desta, renova a sessão nesse intervalo, cabeçalho e cookie divergem e a API responde `403 CSRF_INVALID`. Com `fetch`, esse intervalo praticamente não existe.

**Reproduzido** nos três navegadores, com a janela alargada pela sonda até a renovação terminar: resposta 403, foto "Não enviada" com "Atualize a página", sem nova tentativa. Sem alargar, a leitura de três fotos de 9 MB levou 16 ms no Chromium e de 50 a 86 ms no Firefox e no WebKit. É raro, e "Tentar as que falharam" resolve.

**Sugestão:** ler o corpo antes de montar os cabeçalhos, e cobrir com um teste que passe pelo `createSessionFetch`. Hoje o `xhr-upload.test.ts` testa o transporte isolado.

### 5. Sessão encerrada com fila: aviso de saída e envios inúteis (baixa)

**Onde:** `PhotosPage.tsx:130` (o `LeaveGuard` liga o `beforeunload`) e `queue.ts:125`.

A sessão acaba, por logout em outra aba ou suspensão, e o app vai para o login. O navegador pergunta se a pessoa quer sair, porque há envios pendentes. Se ela fica, o app não tenta o login de novo, e a fila envia cada arquivo restante só para receber 401.

**Reproduzido** nos três navegadores: 12 fotos na fila sem cookies de sessão, aviso recusado, 12 envios, 12 falhas e a página ainda em `/fotos`. Com 200 fotos de 10 MB, são até 2 GB enviados à toa. O aviso na saída para o login já existia no editor de projetos; a fila que continua é nova.

**Sugestão:** cancelar a fila em `session:ended`, ou parar no primeiro 401.

### 6. `adopt` recria o cache do projeto, e a tela abre sem reler (baixa)

**Onde:** `apps/web/src/modules/projects/components/ProjectEditor.tsx:96`.

`projectQuery` usa `gcTime: 0` para sempre ler ao abrir. O `setQueryData` novo roda também depois de a tela sair. Nesse caso ele cria a consulta com o `gcTime` padrão, de 5 minutos, e com `staleTime: Infinity` ela não é relida.

**Reproduzido** nos três navegadores: clicar em Finalizar, ir para a lista antes da resposta (atrasada 1,5 s pela sonda), reabrir o projeto por outra sessão e abri-lo pela lista. Nenhuma leitura na API, e a tela mostra "Reabrir" num projeto que já está em rascunho.

**Efeito:** dados velhos e um 409 à toa. O servidor continua protegido pela `revision`.

**Sugestão:** `setQueryData(chave, (current) => current && fresh)`, como a `PhotosPage` já faz.

### 7. Foto removida durante a releitura volta à tela (baixa)

**Onde:** `PhotosPage.tsx:52-55`.

`findLate` junta à lista tudo o que veio na leitura e não está na tela. Uma foto removida depois do início da leitura volta.

**Reproduzido** nos três navegadores, com a leitura atrasada 2,5 s: tela "1 de 200 fotos", API vazia. As ações nela dão 404. A janela normal é a duração de um `GET`.

**Sugestão:** guardar os ids removidos nesta visita e ignorá-los em `findLate`.

## Notas (sem ação obrigatória)

1. **Arquivo grande com o access vencido falha no proxy do Vite.** Com PNG de 9 MB, o `vite preview` deu 502 (`write EPIPE`) porque a API responde 401 antes de ler o corpo. O 401 não chega ao app, e a sessão não é renovada pelo envio. **Com o Caddy 2.11 e as opções de corpo e transporte do `deploy/Caddyfile`, funcionou** com 1, 2 e 3 fotos, no Chromium e no Firefox: 401, uma renovação e 201. Afeta o desenvolvimento, não a produção. O E2E usa PNG minúsculo e não mostra isso.
2. **Arquivo apagado do disco enquanto está na fila** aparece como falha de conexão no Chromium e no WebKit, depois de 13 s de tentativas. Reproduzido. A importação evita isso com uma cópia em memória, inviável para 200 fotos; uma mensagem própria basta.
3. **`LeaveGuard` na importação de planilha:** com a janela aberta, o fim da importação agora sai da tela sem mostrar o resumo. Deduzido, não reproduzido.
4. **ADR-013 §2.4** diz "só `src/api/` chama `fetch`". O XHR está em `src/api/` e passa pela mesma camada, então o espírito é respeitado. O ESLint não recusa `XMLHttpRequest` fora dali; vale acrescentar.

## O que foi conferido na sessão

- **Origem:** `upload` só aceita `/api/`, e a checagem de origem do `sessionFetch` vem antes do transporte.
- **Renovação:** usa sempre o `fetch`. O transporte só leva a chamada e a repetição dela. Várias fotos com 401 geram uma renovação só.
- **Corpo da repetição:** a foto chega íntegra depois da renovação, nos três navegadores.
- **Cabeçalhos:** o `multipart` com boundary, o CSRF e o `X-Request-Id` seguem no XHR. Nenhum segredo em URL ou log.
- **Cancelamento:** `AbortError` passa pela camada sem virar falha de rede, também antes do envio.
- **Limite por minuto:** a fila para uma vez e não gasta tentativas.
- **Isolamento e escopo:** a API não mudou. A tela esconde as ações de quem só tem `projects:view`.

## Comandos rodados

| Comando | Resultado |
|---|---|
| Front: `typecheck` e `lint` | ok |
| Front: `test` | ok: 60 arquivos, 594 testes |
| Front: `build` e `bundle:check` | ok |
| E2E `chromium`: `project-photos` e `projects` | ok: 7 passaram |
| E2E `a11y` e `sessao-chromium` | ok: 23 passaram |
| E2E `sessao-firefox` e `sessao-webkit` | ok: 16 passaram em cada |
| `project-photos.spec.ts` no Firefox e no WebKit (configuração temporária) | ok: os 2 cenários em cada |
| Busca nas linhas novas por `console.`, `TODO`, `any`, `eslint-disable` e `ts-expect` | nada |

As contagens do E2E incluem o seed. **Sondas:** um spec e uma configuração temporários em `apps/web`, já apagados, e contêineres próprios do Caddy, já removidos. Nenhum arquivo versionado foi alterado.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck`, `lint` e `test` do front verdes. N/A na API: nenhum arquivo dela mudou, e não rodei os comandos dela
- [x] Sem `console.log`, `any` injustificado ou `TODO`

**Segurança**
- N/A `config.access`: nenhuma rota nova ou alterada
- N/A filtro por `organization_id`: nenhuma consulta nova
- [x] Nenhum segredo em resposta, log, auditoria, URL ou teste
- N/A Zod: nenhuma entrada nova na API. A tela confere tipo, tamanho e vagas, e a API confere de novo

**Banco**
- N/A os três itens: sem migration nem escrita nova

**Contratos e documentação**
- N/A schemas de resposta: o contrato da API não mudou
- [x] Especificação §7 atualizada, com fragmento do changelog. A correção do achado 1 pode pedir outro ajuste
- [x] Nenhum ADR aceito alterado; nenhuma decisão de arquitetura nova (nota 4)
- N/A `.env.example`: nenhuma variável nova

**Operação**
- N/A auditoria, métricas e logs: nada novo no servidor
- N/A cache do servidor. O cache do front tem os achados 2 e 6

## Fora da revisão

- **Produção de verdade:** o Caddy foi testado em HTTP local, com parte do `Caddyfile`. HTTPS, HTTP/2 e HTTP/3 e os cookies `__Host-` não foram exercitados.
- **Celular e Safari reais:** o WebKit é o do Playwright. Arrastar no toque não foi testado.
- **Volume:** não enviei 200 fotos nem 1 GB, e não medi a memória do navegador. O limite de 60 por minuto foi conferido no código e no teste unitário, não na API.
- **Código da API de fotos (B15):** lido só para entender o comportamento.
- **E2E dos outros módulos e o projeto `auvo`:** não rodados.

## Resposta do autor (2026-12-25)

Todos os achados foram corrigidos, cada um com teste. O cenário novo de `e2e/project-photos.spec.ts` rodou três vezes em cada um dos três navegadores, com uma configuração temporária.

| Achado | Correção |
|---|---|
| 1 | A fila marca o envio que ficou sem resposta e, antes de repetir, relê o projeto e procura uma foto nova com o mesmo nome (`UploadQueue.mayHaveArrived`, `PhotoList.match`). Se a releitura falha, conta como tentativa e nada é enviado. Com o arquivo já entregue, a espera é de pelo menos 3 s |
| 2 | Com o arquivo entregue, cancelar não aborta: espera a resposta e apaga a foto (se não der, mostra). A tela de fotos relê o projeto sempre que abre |
| 3 | `LeaveGuard` só segue a saída sozinho com `follow`, que a tela de fotos liga quando nada falhou. Sem ele, a janela fecha e a tela fica |
| 4 | O corpo é lido antes de montar os cabeçalhos (`session-fetch.ts`), com teste que passa pelo `createSessionFetch` |
| 5 | No fim da sessão, a fila para e o que faltava vira falha. A ida ao login sai depois do redesenho, para o aviso do navegador não aparecer |
| 6 | `setQueryData` só atualiza o cache que existe |
| 7 | `PhotoList` guarda as removidas nesta visita e as ignora nas releituras |

**Notas:** a 3 (importação) sai com a correção do achado 3, porque `follow` é desligado por padrão. A 4 virou regra do ESLint. A 1 afeta só o desenvolvimento, e a 2 fica como está: a mensagem é imprecisa, mas nada se perde.

**Limites que ficam no achado 1**, sem chave de idempotência na API:
- a API ainda gravando depois da espera, ou duas fotos de mesmo nome sem resposta ao mesmo tempo: a foto é enviada de novo e a cópia aparece na grade;
- outra pessoa enviar ao mesmo projeto, durante a visita, uma foto de mesmo nome, e a resposta desta se perder: a tela toma a foto da outra pessoa por esta.

As correções dos achados 4 e 5 mexem na camada de sessão. Por isso uma nova sessão revisa o commit delas (`DEVELOPER.md` §7.3).
