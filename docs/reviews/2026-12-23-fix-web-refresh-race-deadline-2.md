# Segunda revisão independente: branch `fix/web-refresh-race-deadline` (PR #52)

**Commit revisado:** `8b6fbb8a900ee5152e0755fff606be7de3f5e2e3` ("fix(web): bound the refresh race wait by the clock (F07 review)"). Diff `git diff 8d85dea..8b6fbb8`: 8 arquivos, +154 −6.

**Área sensível:** sessão do front, em `apps/web/src/api/session-fetch.ts` (`DEVELOPER.md` §7.3, item 4).

**Quando:** depois do merge. O PR entrou na `Developer` em `c375ea2`, cuja árvore é idêntica à do commit revisado. O resultado vale para o código atual.

**Sessão:** nova, sem o histórico de quem escreveu o código nem da revisão da F07.
- A conclusão foi formada antes de ler os relatórios de 2026-12-23. Eles foram lidos depois, só para a comparação no fim deste arquivo.
- Duas exposições antes disso: o painel `docs/TAREFAS-RESTANTES.md`, que está no diff e resume a revisão da F07 ("sem achado alto ou médio", dois baixos), e duas linhas soltas do relatório da F07 que uma busca no diff mostrou (sobre `console.log` e `any`).
- `docs/memory/` não foi lida.

## Resultado

- **Nenhum achado de gravidade alta, média ou baixa.** Nada a reverter nem a corrigir.
- **A correção está certa:** a espera depois do `409 refresh_race` passa a ter prazo pelo relógio, e o teste novo falha sem ela.
- **Nada afrouxa a sessão:** CSRF, checagem de origem, *single-flight*, repetição única e fim de sessão não mudam.
- Ficam quatro notas, sem ação obrigatória.

## O que foi conferido em `session-fetch.ts`

O diff só troca a condição de parada de `waitForOtherTabCookies` (linhas 114-120).

- **Relógio:** `performance.now()` não volta atrás quando a hora do sistema muda. Um acerto de relógio não encurta nem prolonga a espera.
- **Cookie já trocado:** se ele mudou antes de o `409` chegar, o laço nem começa. A repetição sai na hora, como antes.
- **Valor comparado:** `csrfCookie` é lido no início de `refresh()`, antes do envio, sem `await` entre a leitura e a montagem do cabeçalho.
- **Prazo esgotado:** quem chama relê o cookie. Sem ele, `session:ended` com `UNAUTHENTICATED` e nenhuma repetição; com ele, uma repetição. Segue o `SPEC.md` §8.2, passos 4 e 5.
- **Cookie que chega junto com o fim do prazo:** não se perde, porque a repetição lê o cookie de novo em `send()`.
- **Chamadas simultâneas:** continuam na mesma promessa `renewing`, e `generation` só aumenta depois da espera.

**Espera medida**, com relógio virtual e sem o cookie novo chegar:

| Duração de cada timer | Espera total |
|---|---|
| 25 ms (normal) | 2,0 s |
| 1 s | 2,0 s |
| 1.999 ms | 4,0 s |
| 60 s | 60 s |

**Mutações**, com os 31 testes de `session-fetch.test.ts`:

| Mudança em `session-fetch.ts` | Resultado |
|---|---|
| Versão anterior (`8d85dea`) | falha só o teste novo |
| Sem a checagem do prazo | 2 falham |
| Prazo zero (sem espera) | 2 falham |
| `Date.now()` no lugar de `performance.now()` | todos passam (nota 2) |

## O que foi conferido no resto do diff

- **API:** só muda o texto da descrição de `POST /api/auth/refresh`. Acesso, schemas e comportamento são os mesmos.
- **Gerados:** o `schema.d.ts` gerado de novo é idêntico ao commitado, e o teste `openapi-file` confirma o `openapi.json`.
- **Documentação:** o fragmento do changelog existe, e nem a versão do `SPEC.md` nem os ADRs foram tocados. O `SPEC.md` já dizia "até 2 s".

## Notas (sem ação obrigatória)

1. **O prazo pode passar em até um timer** (`session-fetch.ts:117-118`). O laço só olha o relógio quando o timer dispara. Se o navegador soltar os timers de uma aba oculta uma vez por minuto, a espera chega a cerca de 1 min. Antes seriam 80 voltas, ou 80 min. O fragmento do changelog diz que a espera "não cresce numa aba oculta": o exato é que ela não se acumula.
2. **O teste não protege a escolha do relógio** (`session-fetch.test.ts:189-201`). Trocar por `Date.now()` passa em tudo. O comentário do código diz "pelo relógio", mas não diz que ele precisa ser monotônico.
3. **A descrição no OpenAPI não cita o limite** (`auth.routes.ts:61`). "Espere o cookie CSRF mudar" ao pé da letra é uma espera sem fim se a resposta da outra aba se perder. Faltam o "até 2 s; no limite, repita assim mesmo" e o caso do cookie que some, que estão no `SPEC.md` §8.2. O único cliente atual, o front, já trata os dois.
4. **Processo.** O merge veio antes do relatório, e o §7.3 (itens 4 e 5) pede o contrário. O PR também entrou com *merge commit*, e o item 5 pede *squash* para a `Developer`.

## Comandos rodados

| Comando | Resultado |
|---|---|
| Front: `tsc -b` e `eslint .` | ok |
| Front: `vitest run` | ok |
| Front: `vite build` e `check-bundle.mjs` | ok, dentro do limite |
| API: `tsc --noEmit` e `eslint .` | ok |
| API: `vitest run` | ok: 954 passaram, 8 pulados |
| E2E, em 5 vagas ao mesmo tempo (`E2E_SLOT` de 1 a 5) | ok: 76 de 76, contando o `setup` uma vez. Sessão em Chromium, Firefox e WebKit, módulos, Auvo e axe |
| Busca nas linhas novas por `console.`, `any`, `TODO`, `eslint-disable` e `@ts-` | nada no código |

Tudo rodou numa cópia de `8b6fbb8`, fora do repositório, com as dependências já instaladas. O único arquivo gravado no repositório é este relatório.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck`, `lint` e `test` da API e do front verdes
- [x] Sem `console.log`, `any` injustificado ou `TODO`

**Segurança**
- N/A `config.access`, `organization_id` e Zod: nenhuma rota, consulta ou entrada muda
- [x] Nenhum segredo em resposta, log, auditoria, URL ou teste

**Banco**
- N/A: sem migration, consulta ou escrita nova

**Contratos e documentação**
- [x] Schemas de resposta intactos, e a rota continua no OpenAPI
- [x] Fragmento do changelog presente. `SPEC.md`: N/A, o requisito não mudou
- [x] Texto de ADR aceito intocado. ADR novo: N/A, nenhuma decisão mudou
- N/A `.env.example`: sem variável nova

**Operação**
- N/A auditoria, logs, métricas e cache: o comportamento da API não muda

## Fora da revisão

- **Aba oculta num navegador real:** o atraso dos timers foi simulado.
- **Produção em HTTPS:** o E2E usa HTTP local, com cookies sem prefixo.
- **CI no GitHub, texto do PR e aprovação humana:** não verificados, porque o `gh` não está instalado aqui.
- **`pnpm audit`:** não foi rodado. As dependências não mudaram.

## Comparação com os relatórios de 2026-12-23

Lidos depois da conclusão, que não mudou.

- **[Primeira revisão do PR #52](2026-12-23-fix-web-refresh-race-deadline.md):** mesma conclusão, sem achado no código. As notas 1 e 4 daqui coincidem com as notas 1 e 2 de lá. As notas 2 e 3 são novas. A ressalva de independência daquela sessão, que havia sugerido a correção, não se aplica a esta.
- **[Revisão da F07](2026-12-23-feat-web-f07-e2e-acessibilidade.md):** o achado 1 está corrigido. O achado 2 também, com o complemento da nota 3.

## Resposta do autor

Em 2026-12-23, na branch `docs/panel-f07-revisao`:

- **Nota 1:** o fragmento do changelog foi corrigido. O código fica como está.
- **Notas 2 e 3:** registradas no painel (seção 3, "F07"), para a próxima mudança no cliente ou na rota.
- **Nota 4:** procede. Nos próximos PRs em área sensível, o relatório vem antes do merge, e a branch de trabalho entra por *squash*.
