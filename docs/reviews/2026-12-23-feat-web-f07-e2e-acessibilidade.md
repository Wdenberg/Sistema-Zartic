# Revisão independente: branch `feat/web-f07-e2e-acessibilidade` (F07, PR #49)

**Commit revisado:** `e8c1aadf4727408701177a687511b8b42d5aec66` ("feat(web): E2E suite in CI and accessibility (F07)"). Diff `git diff 8bb08ec..e8c1aad`: 34 arquivos, +1034 −141.

**Área sensível:** sessão e cookies do front, em `apps/web/src/api/session-fetch.ts` (`DEVELOPER.md` §7.3, item 4).

**Quando:** depois do merge. O PR #49 entrou na `Developer` sem este relatório. `apps/`, `SPEC.md`, `package.json` e `pnpm-lock.yaml` não mudaram entre o commit revisado e o HEAD da `Developer` (`8d85dea`), então o resultado vale para o código atual.

**Sessão:** nova, sem o histórico da conversa que escreveu o código. Além do material do item 4, ela leu o relatório de entrega da F07 (que está no diff), o painel `docs/TAREFAS-RESTANTES.md` e duas notas de `docs/memory/` (o índice e a de revisão e ADR), que são da autoria.

## Resultado

- **Nenhum achado de gravidade alta ou média.** Nada exige reverter ou corrigir com urgência.
- **A correção do `409 refresh_race` está certa** e segue o `SPEC.md` §8.2, passo 4. Os testes novos falham sem ela.
- **Nada afrouxa a sessão:** CSRF, checagem de origem, repetição única, *single-flight* e fim de sessão continuam como estavam.
- **Dois achados de gravidade baixa:** o limite de 2 s não vale em aba oculta, e a descrição da rota no OpenAPI ficou desatualizada.
- Ficam quatro notas, sem ação obrigatória.

## Achados

### 1. O limite de 2 s conta voltas do laço, não tempo (baixa)

**Onde:** `apps/web/src/api/session-fetch.ts:114-118` (`waitForOtherTabCookies`).

O laço soma 25 ms por volta (`waited += RACE_POLL_MS`), sem olhar o relógio. O navegador atrasa os timers encadeados de aba oculta: para cerca de 1 s e, no Chrome, para até 1 min depois de alguns minutos oculta. São 80 voltas, então o limite cresce junto.

| Atraso de cada timer (simulado) | Espera total sem cookie novo |
|---|---|
| nenhum | 2 s |
| 1 s | 80 s |
| 1 min | 4.800 s (80 min) |

**Quando acontece:** a aba precisa estar oculta durante a espera, e o cookie novo não pode chegar (por exemplo, a resposta da renovação se perdeu). Se o cookie chega, a espera acaba na volta seguinte, no máximo um timer depois.

**Efeito:** a renovação é compartilhada, então toda chamada da aba que receba `401` nesse período espera junto. Ao voltar para a aba, os timers normalizam e o resto da espera passa em até 2 s. Não há perda de dados nem brecha de segurança. Por isso a gravidade é baixa.

**Sugestão:** usar um prazo, `const deadline = performance.now() + RACE_WAIT_MS`, e repetir enquanto `performance.now() < deadline`. Vale um teste em que cada timer demora 1 s. Como mexe na área sensível, a correção pede nova revisão do commit.

### 2. A descrição do refresh no OpenAPI ainda manda repetir na hora (baixa)

**Onde:** `apps/api/src/modules/auth/auth.routes.ts:61`, e os gerados `apps/api/openapi.json:13027` e `apps/web/src/api/schema.d.ts:419`.

O texto diz que, no `refresh_race`, "basta repetir a chamada original". A F07 mostrou que isso pode levar um `401`, e o `SPEC.md` §8.2 passou a pedir a espera pelo cookie CSRF. Quem escrever outro cliente pelo `/docs` repete o defeito corrigido aqui.

**Sugestão:** "espere o cookie CSRF mudar e repita a chamada original (`SPEC.md` §8.2)", e gerar os dois arquivos de novo.

## Notas (sem ação obrigatória)

1. **`403 CSRF_INVALID` no refresh com o cookie novo já presente** (`session-fetch.ts:147-150`). É outra forma da mesma corrida: a outra aba troca o cookie entre a leitura e o envio. A chamada termina em erro, sem repetir (reproduzido na sonda P3). É anterior à F07, está descrito no `SPEC.md` §8.2 e listado como pendência na entrega. Tratar como o `409` seria uma boa melhoria, em tarefa própria e com mudança da especificação.
2. **Espera esgotada na abertura do app.** Se o `/me` recebe `401` depois do limite, o `SessionGate` mostra "Sua sessão terminou" com o link de login, embora o cliente não tenha emitido `session:ended`. O comentário de `SessionGate.tsx` diz que ele já emitiu. O comportamento é anterior à F07, e o link resolve para o usuário.
3. **O E2E vence o access apagando o cookie** (`e2e/session.ts:49`), o que gera `UNAUTHENTICATED`. O caminho `TOKEN_EXPIRED` fica com os testes unitários, que o cobrem.
4. **ADR-013 §2.4** resume o passo como "`409` […] também repete a original". Não contradiz a espera, que é detalhe do §8.2. Uma errata é opcional.

## O que foi conferido em `session-fetch.ts`

- **Sinal de que os cookies chegaram:** a API gera um CSRF com nonce novo a cada renovação (`csrf.ts`, `issue`), então o valor sempre muda. Ele é o último dos três cookies da resposta (`setSessionCookies`: access, refresh, CSRF).
- **Valor de comparação:** o cookie é lido antes do envio do refresh. Se ele mudar antes de o `409` chegar, a espera termina na primeira checagem.
- **Repetição única:** continua uma só, a partir da cópia feita antes do envio. Três POST simultâneos fizeram um refresh e uma repetição cada (P2).
- **Chamadas feitas durante a espera:** entram na mesma renovação. As que recebem o `401` depois dela só repetem, pela contagem `generation`.
- **Logout em outra aba durante a espera:** `session:ended` sai uma vez, com `UNAUTHENTICATED`, e nada é repetido, mesmo com três chamadas pendentes (P4).
- **Limite esgotado:** repete uma vez, devolve o `401` e não encerra a sessão, como diz o §8.2.
- **Segredos:** o cookie CSRF só é comparado em memória. Nada vai para log, URL ou evento.

## O que foi conferido no resto do diff

- **CI (`ci.yml`):** o job `e2e` roda com `contents: read` e sem segredos. O recorte por arquivos fica nos passos, então o job sempre reporta. O artefato de falha só tem dados fictícios.
- **Serviços do E2E:** portas só em `127.0.0.1`, dados em memória e nome de projeto próprio por vaga. O `down --volumes` só atinge esse projeto.
- **Auvo simulado:** o desvio fica em `e2e/auvo/redirect.mjs`, carregado só pelo ambiente do E2E. A API não ganhou variável para trocar o endereço do Auvo. O teste confere que o único POST recebido é o `/v2/login`.
- **Ambiente da API no E2E:** segredos fictícios, e o banco é sempre o do Compose.
- **`UserMenu.tsx`:** o nome acessível continua "Menu de …", agora em texto para leitor de tela. As iniciais ficam com `aria-hidden`.
- **CSS:** só cores de texto e ícone mudam, para `--muted`, `--amber` e `--green`. Nos fundos claros medidos, o menor contraste é 5,49:1 (mínimo AA: 4,5:1).
- **Dependência nova:** `@axe-core/playwright`, só de desenvolvimento, com a justificativa na entrega. Nada entra no bundle.

## Comandos rodados

| Comando | Resultado |
|---|---|
| `pnpm --filter web typecheck` e `lint` | ok |
| `pnpm --filter web test` | ok: 49 arquivos, 472 testes |
| Build e `check-bundle.mjs`, numa cópia de `e8c1aad` | ok, todos dentro do limite |
| E2E, em 4 vagas ao mesmo tempo (`E2E_SLOT` de 0 a 3) | ok: 76 de 76, contando o `setup` uma vez. Chromium, Firefox, WebKit, Auvo e axe |
| API: `typecheck` e `lint` | ok |
| API: `vitest run`, em 2 partes | ok: 954 passaram, 8 pulados |
| Mutação: sem a chamada a `waitForOtherTabCookies` | 2 testes de `session-fetch.test.ts` falham, como esperado |
| Busca no diff de `apps` e `.github` por `console.`, `TODO`, `any`, `eslint-disable` e `ts-expect-error` | nada |

**Sondas** (script em Node, fora do repositório, com `fetch` e cookies falsos): P1, espera com timers atrasados (achado 1); P2, três chamadas juntas; P3, `403` com cookie novo (nota 1); P4, logout durante a espera.

A mutação e as sondas rodaram em cópias. Nenhum arquivo versionado foi alterado.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck`, `lint` e `test` da API e do front verdes
- [x] Sem `console.log`, `any` injustificado ou `TODO`

**Segurança**
- N/A `config.access`, `organization_id` e Zod: o diff não toca a API
- [x] Nenhum segredo em resposta, log, URL ou teste: as credenciais do E2E são fictícias

**Banco**
- N/A: sem migration nem consulta nova

**Contratos e documentação**
- N/A schemas de resposta: a API não mudou. A descrição da rota ficou para trás (achado 2)
- [x] `SPEC.md` §8.2 atualizado, sem mexer na versão, e fragmento do changelog presente
- [x] Texto de ADR aceito intocado. ADR novo: N/A, nenhuma decisão de arquitetura mudou
- N/A `.env.example`: as variáveis novas são só do E2E

**Operação**
- N/A auditoria, métricas e cache: nada de backend

## Fora da revisão

- **Job `e2e` no GitHub:** não foi verificado. Os cenários rodaram só nesta máquina.
- **Produção em HTTPS:** o E2E usa HTTP local, com cookies sem prefixo. A escolha do nome do cookie não mudou neste diff.
- **Aba oculta num navegador real:** o achado 1 foi medido com timers simulados, não com uma aba em segundo plano.
- **`pnpm audit`:** não foi rodado. As dependências de produção não mudaram.
- **Avaliação visual das cores:** só o contraste foi conferido, não a aparência de cada tela.
- **Texto do PR #49:** não foi lido, porque o `gh` não está instalado aqui.

## Resposta do autor

Em 2026-12-23, na branch `fix/web-refresh-race-deadline`:

- **Achado 1: corrigido.** A espera usa um prazo pelo relógio (`performance.now()`). O teste novo, com cada timer levando 1 s, falhava antes da correção e passa agora. Os cenários de sessão do E2E passaram em Chromium, Firefox e WebKit. Como a mudança é na área sensível, este commit pede nova revisão.
- **Achado 2: corrigido.** A descrição da rota manda esperar o cookie CSRF mudar e repetir uma vez. `openapi.json` e `schema.d.ts` gerados de novo.
- **Nota 1:** fica como pendência no painel (seção 3, "F07"), numa tarefa própria.
- **Notas 2, 3 e 4:** sem mudança. São comportamentos anteriores à F07, já cobertos ou sem contradição.
