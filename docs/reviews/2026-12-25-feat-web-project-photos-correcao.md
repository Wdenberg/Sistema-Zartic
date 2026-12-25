# Revisão independente da correção: branch `feat/web-project-photos` (F12)

**Commit revisado:** `d706cb4563e769ff13c71d3ee7a9130f23816cdf` ("fix(web): address the independent review of the photos screen"), diff `git diff f697cd5..d706cb4`, no contexto do resto da branch.

**Motivo:** a correção dos achados 4 e 5 do [relatório anterior](2026-12-25-feat-web-project-photos.md) mexeu na camada de sessão do front (`DEVELOPER.md` §7.3, item 4).

**Sessão:** nova, sem o histórico da conversa que escreveu o código.

## Resultado

- **Nenhum achado na área sensível** (`session-fetch.ts`, `client.ts`, `xhr-upload.ts`).
- **Um achado médio novo, a corrigir antes do PR:** com duas fotos de mesmo nome, a procura pelo nome pode dar por enviada uma foto que nunca chegou. Ela se perde sem aviso.
- **Três achados baixos novos**, todos na mesma procura (`queue.ts` e `photo-list.ts`).
- Dos 7 achados anteriores, 6 estão corrigidos. O 1 está corrigido no caso relatado, mas a correção criou os achados abaixo.

## Situação dos 7 achados

| Achado | Situação | Como conferi |
|---|---|---|
| 1. Resposta perdida duplica | **Corrigido no caso relatado**, com os defeitos novos 1 a 4 | E2E do autor no Chromium; sondas no Chromium e no Firefox |
| 2. Foto gravada depois do cancelamento | Corrigido | (a) cancelar no preparo: E2E do autor no Chromium. (b) sair no preparo e voltar: sonda nos três navegadores, tela e API vazias |
| 3. Saída automática esconde falhas | Corrigido | E2E do autor no Chromium, pelo link. O Voltar foi conferido no código |
| 4. CSRF antes do corpo | Corrigido | Código, e teste unitário que passa pelo `createSessionFetch` |
| 5. Sessão encerrada com fila | Corrigido | E2E do autor no Chromium; sonda nos três navegadores com a janela de saída aberta, pelo link e pelo Voltar: vai ao login, sem aviso do navegador |
| 6. `adopt` recria o cache | Corrigido | Sonda unitária: sem cache, a atualização não cria a consulta. O cenário completo no navegador não foi repetido |
| 7. Foto removida volta | Corrigido | Código e teste unitário, nas duas releituras |

## Achados novos

### 1. Duas fotos de mesmo nome: uma se perde, e a tela diz que foi enviada (média)

**Onde:** `apps/web/src/modules/projects/photos/queue.ts:158-162` (`mayHaveArrived`) e `:170`; `photo-list.ts:61-64` (`match`).

A fila só desconfia de outra foto de mesmo nome enquanto ela está no ar ou na lista, ainda sem resposta. Quando a outra termina ou é cancelada, a dúvida é esquecida, mas a cópia que ela deixou no projeto continua lá. A foto seguinte de mesmo nome toma essa cópia por sua e não é enviada.

**Cenário a:** `image.png` (1) e `image.png` (2), de pastas diferentes, no mesmo lote.
1. A API grava a 1, e a resposta se perde.
2. A 2 ainda está no ar, então a fila reenvia a 1. A API fica com duas cópias dela.
3. O envio da 2 cai antes de chegar.
4. A fila procura a 2, acha a primeira cópia da 1 e encerra.

**Reproduzido** no Chromium e no Firefox, contra a API real. A sonda cortou a resposta da 1 e derrubou o envio da 2 depois de 2,5 s. Houve 3 envios, e o lote terminou sem falha na tela. A API tem duas fotos de 320 px, as duas da 1. A 2, de 2.000 px, não está no projeto.

**Cenário b:** a API grava a 1, a resposta se perde, e a pessoa a cancela na espera. Depois ela escolhe outra foto de mesmo nome, e esse envio também cai antes de chegar. A fila acha a cópia da 1, e a nova se perde. **Reproduzido** em teste unitário, com a fila e a lista reais e uma API falsa.

**Efeito:** contraria o comentário do próprio código ("repetir é melhor que perder") e a especificação (`catalogo-projetos.md:338`: "envia de novo"). Os limites que o autor registrou não citam este caso. É preciso nome repetido e duas falhas próximas, mas a perda é silenciosa.

**Sugestão:** guardar, durante toda a visita, o nome de cada envio que ficou sem resposta e de qual item ele era, mesmo depois de o item terminar ou sair da fila. Se outro item de mesmo nome já ficou sem resposta, não procurar: enviar de novo. Cobrir os dois cenários com teste.

### 2. Cancelar durante a procura pode apagar a foto de outra pessoa (baixa)

**Onde:** `queue.ts:168` e `:172`.

O cancelamento apaga a foto que voltar, venha ela do envio ou da procura. A da procura é só um palpite pelo nome.

**Cenário:** o envio de `fachada.jpg` cai sem chegar. Outra pessoa envia ao mesmo projeto uma `fachada.jpg`. A primeira cancela enquanto a procura está em andamento, e a foto da outra pessoa é apagada, sem confirmação. O autor registrou que a tela pode tomar uma foto pela outra, mas não que pode apagá-la.

**Reproduzido** em teste unitário. A janela é a duração de um `GET`.

**Sugestão:** só apagar a foto que veio da resposta do próprio envio. A achada na procura fica na grade.

### 3. Foto achada na procura: a ordem da tela difere da gravada (baixa)

**Onde:** `photo-list.ts:31-38` (`arrive`), usado em `PhotosPage.tsx:63-66`.

`arrive` devolve `null` quando a foto fica por último na tela, supondo que ela também é a última na API. Isso vale para a que acabou de ser gravada, não para a achada, que foi gravada antes.

**Cenário:** `a.png` e `b.png` no mesmo lote. A `b` é gravada primeiro e perde a resposta; depois chega a `a`. A tela mostra `a, b`, e a API guarda `b, a`.

**Reproduzido** no Chromium e no Firefox. O PDF segue a ordem da API, diferente da que a pessoa vê, até ela recarregar ou mover uma foto.

**Sugestão:** para a foto achada, gravar a posição também quando ela é a última na tela.

### 4. Releitura por erro durante a espera: a foto é enviada de novo (baixa)

**Onde:** `photo-list.ts:46-50` (`restore`).

`complete` marca as fotos que descobre como "sem explicação", e `match` as aceita. `restore` põe as mesmas fotos na tela sem marcar, e `match` passa a ignorá-las.

**Cenário:** a API grava a foto e a resposta se perde. Na espera de 3 s, mover ou marcar outra foto falha, e a tela relê o projeto. A foto aparece na grade, a procura não a aceita, e a fila a envia de novo.

**Reproduzido** em teste unitário: dois envios. É o achado 1 anterior de volta, numa situação rara.

**Sugestão:** `restore` marcar as fotos que não estavam na tela, como `complete` faz.

## Notas (sem ação obrigatória)

1. **Nomes que a API muda e `sameName` não acompanha** (`photos.ts:55-57`): espaço antes da extensão (`sala .jpg`), marcas invisíveis de direção e nomes acima do limite da API. A procura não acha, e a foto pode repetir. Conferido em teste unitário contra a regra de `photoFileName`.
2. **Cancelar em "Sem resposta. Tentando de novo…"** não apaga a foto já gravada. Ela aparece na grade se a API já terminou. A especificação só promete apagar quando a API responde.
3. **Releitura que falha ao abrir as fotos:** com o projeto em cache, a tela abre com os dados antigos e não avisa. Deduzido.

## O que foi conferido na sessão

- **CSRF e corpo:** o token é lido depois do corpo e logo antes do `xhr.send`. Na repetição, o corpo vem da cópia, e o token é lido de novo.
- **`fetch` comum:** as outras chamadas seguem como antes, com `credentials`, `no-store` e o cabeçalho montado na hora do envio.
- **Cabeçalhos do XHR:** o `Content-Type` com o boundary continua vindo da requisição original. A API recebeu os arquivos nas sondas.
- **Cancelamento:** um sinal cancelado durante a leitura do corpo ainda rejeita com `AbortError`, antes de abrir o XHR.
- **Origem:** a checagem continua antes do transporte, e `upload` só aceita `/api/`.
- **Ida ao login adiada:** continua única, e o endereço é calculado na hora de sair. A fila para antes dela.
- **`LeaveGuard` no editor e na importação:** sem `follow`, a janela fecha, e a tela fica com o resultado. Os E2E das duas telas passaram.
- **ESLint:** recusa `XMLHttpRequest` e `window.XMLHttpRequest` fora de `src/api/`.

## Comandos rodados

| Comando | Resultado |
|---|---|
| Front: `typecheck` e `lint` | ok |
| Front: `test` | ok: 61 arquivos, 605 testes |
| E2E `chromium`: `project-photos`, `projects` e `catalog-import` | ok: 10 passaram |
| E2E `sessao-chromium` e `sessao-firefox` | ok: 31 passaram |
| E2E `sessao-webkit` | ok: 16 passaram |
| Sondas no Chromium, no Firefox e no WebKit | rodaram; resultados acima |
| Sondas unitárias dos achados 1 a 4 | falham como descrito |
| Front: `build` e `bundle:check` | ok, com a alteração local descrita abaixo |

As contagens do E2E incluem o seed. As sondas saíram do repositório.

**Alteração que não é desta revisão:** durante o trabalho, `apps/web/scripts/check-bundle.mjs` apareceu modificado e sem commit (base da `PhotosPage` de 5,3 para 5,9). Não faz parte do commit revisado, e não toquei nela.

## Fora da revisão

- **WebKit nos achados 1 e 3:** o `route.fetch` do Playwright não leva o arquivo nele.
- **E2E de fotos do autor no Firefox e no WebKit:** não rodado; só as minhas sondas.
- **Queda de rede real, Caddy com HTTPS, celular e volume** (200 fotos): não exercitados.
- **API:** nenhum arquivo dela mudou; os comandos dela não foram rodados.
- **Resto da branch:** usado só como contexto; vale o relatório anterior.

## Resposta do autor (2026-12-25)

Os quatro achados foram corrigidos, com teste unitário em cada um:

| Achado | Correção |
|---|---|
| 1 | A fila guarda, durante toda a visita, o nome de cada envio que ficou sem resposta ou foi interrompido (`UploadQueue.lost`). Com outro de mesmo nome nessa lista, ou no ar, envia de novo sem procurar |
| 2 | Só é apagada a foto que veio da resposta do próprio envio. A achada pelo nome fica no projeto e aparece na releitura |
| 3 | A posição da foto achada é sempre gravada |
| 4 | `restore` marca as fotos descobertas, como `complete` |

Da nota sobre `sameName`, o espaço antes da extensão passou a ser ignorado. Nos outros nomes raros, a foto pode repetir, e a cópia aparece na grade.

**Commits depois do revisado (`d706cb4`):** estas correções, em `queue.ts`, `photo-list.ts`, `photos.ts` e `PhotosPage.tsx`, e a base de bundle da `PhotosPage` em 5,9 KiB, aprovada pelo mantenedor. Nenhum toca na camada de sessão (`src/api/`), por isso não pedem nova revisão (`DEVELOPER.md` §7.3).
