# Revisão independente: branch `fix/web-refresh-race-deadline` (PR #52)

**Commit revisado:** `8b6fbb8a900ee5152e0755fff606be7de3f5e2e3` ("fix(web): bound the refresh race wait by the clock (F07 review)"). Diff `git diff 8d85dea..8b6fbb8`: 8 arquivos, +154 −6.

**O que ele corrige:** os achados 1 (limite da espera em aba oculta) e 2 (descrição do refresh no OpenAPI) do [relatório da F07](2026-12-23-feat-web-f07-e2e-acessibilidade.md).

**Área sensível:** sessão do front, em `apps/web/src/api/session-fetch.ts` (`DEVELOPER.md` §7.3, item 4).

**Quando:** depois do merge. O PR #52 entrou na `Developer` (`c375ea2`) às 10:57 de 2026-12-23, antes desta revisão. A árvore da `Developer` é idêntica à do commit revisado, então o resultado vale para o código atual.

**Independência, com uma ressalva:** esta sessão não escreveu o código do PR, mas fez a revisão da F07 e sugeriu a correção do achado 1, que o autor seguiu. Ela não é uma sessão nova como o item 4 define. Cabe ao mantenedor decidir se isso basta ou se quer outra revisão, por uma sessão sem esse histórico.

## Resultado

- **Nenhum achado no código.** Os dois achados da F07 estão corrigidos.
- **Nada afrouxa a sessão.** No cliente, só muda a condição de parada da espera. CSRF, repetição única, *single-flight* e fim de sessão continuam iguais.
- Ficam três notas: uma sobre o código, sem ação, e duas sobre o processo e o painel.

## O que foi conferido

**Achado 1, prazo da espera** (`session-fetch.ts:114-120`):
- O laço agora para quando `performance.now()` passa do prazo ou quando o cookie CSRF muda. Esse relógio não volta atrás se a hora do sistema mudar.
- Medido com timers reais atrasados, sem o cookie novo chegar:

| Atraso de cada timer | Antes (calculado: 80 voltas) | Agora (medido) |
|---|---|---|
| nenhum | 2 s | 2,19 s |
| 1 s | 80 s | 2,23 s |
| 5 s | 400 s | 5,08 s |

- Depois do prazo, o fluxo é o mesmo de antes: sem cookie CSRF, a sessão acaba; com ele, repete uma vez e devolve a resposta, sem encerrar a sessão (`SPEC.md` §8.2, passo 4).
- As sondas P2 (três chamadas juntas), P3 (`403` com cookie novo) e P4 (logout durante a espera) da revisão da F07 deram o mesmo resultado na versão nova. A P1 usava tempo virtual e foi trocada pela medição acima.

**Teste novo** (`session-fetch.test.ts:189-201`):
- Cada timer leva 1 s, e a repetição precisa sair em até 3 s.
- Com o `session-fetch.ts` anterior, ele falha (1 envio em vez de 2), e os outros 30 passam. Ele protege a correção.

**Achado 2, OpenAPI:**
- O texto manda esperar o cookie CSRF mudar e repetir uma vez, como o §8.2.
- `openapi.json` e `schema.d.ts` só mudam nessa descrição. O `schema.d.ts` gerado de novo é idêntico ao commitado. Não há mudança de contrato.

**Resposta do autor no relatório da F07:** confere com o código. A nota 1 (`403 CSRF_INVALID` no refresh) está mesmo no painel, seção 3, "F07".

## Notas

1. **O prazo pode passar em um timer.** O laço só olha o relógio quando o timer dispara. Numa aba oculta há minutos, em que o Chrome solta os timers uma vez por minuto, a espera pode chegar a cerca de 1 min. É o limite do navegador, acontece uma vez só, e a repetição sai em seguida. Não precisa de ação.
2. **O fluxo do §7.3 não foi seguido neste PR.** Nas áreas sensíveis, o relatório e a aprovação humana vêm antes do merge (itens 4 e 5), e aqui o merge veio 31 s depois do commit. É o segundo PR seguido em `session-fetch.ts` nessa situação, depois do #49. O #52 também entrou com *merge commit*, e o item 5 pede *squash* de branch de trabalho para a `Developer`. Não há o que desfazer. Vale para os próximos.
3. **O painel ficou desatualizado** (`docs/TAREFAS-RESTANTES.md`, seção 2). Ele diz que falta revisar este commit "antes do merge", e o título da seção ainda cita a revisão da F07. Atualize quando este relatório entrar.

## Comandos rodados

| Comando | Resultado |
|---|---|
| Front: `tsc -b` e `eslint .` | ok |
| Front: `vitest run` | ok: 49 arquivos, 473 testes (eram 472) |
| Front: build e `check-bundle.mjs`, numa cópia de `8b6fbb8` | ok |
| Tipos gerados do `openapi.json`, comparados com o `schema.d.ts` | idênticos |
| API: `typecheck` e `lint` | ok |
| API: `vitest run`, em 2 partes | ok: 954 passaram, 8 pulados |
| E2E, em 5 vagas ao mesmo tempo (`E2E_SLOT` de 0 a 4) | ok: 76 de 76, contando o `setup` uma vez. Chromium, Firefox, WebKit, Auvo e axe |
| Mutação: `session-fetch.ts` de `e8c1aad` com os testes novos | 1 teste falha, o do prazo |

A mutação e as medições rodaram em cópias, fora do repositório. Nenhum arquivo versionado foi alterado.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck`, `lint` e `test` da API e do front verdes
- [x] Sem `console.log`, `any` injustificado ou `TODO`

**Segurança**
- N/A `config.access`, `organization_id` e Zod: na API, só muda o texto de uma descrição
- [x] Nenhum segredo em resposta, log, URL ou teste

**Banco**
- N/A: sem migration nem consulta nova

**Contratos e documentação**
- [x] Descrição da rota de acordo com o `SPEC.md` §8.2, e arquivos gerados em dia
- [x] Fragmento do changelog presente. `SPEC.md`: N/A, o texto já dizia "até 2 s"
- N/A ADR e `.env.example`: nenhuma decisão de arquitetura nem variável nova

**Operação**
- N/A auditoria, métricas e cache: nada de backend

## Fora da revisão

- **Aba oculta num navegador real:** o atraso dos timers foi simulado em Node.
- **CI no GitHub:** não foi verificada. O painel diz que os jobs estão parados pela cobrança da conta.
- **Texto do PR #52 e aprovação humana:** não foram conferidos, porque o `gh` não está instalado aqui.
- **`pnpm audit`:** não foi rodado. As dependências não mudaram.

## Resposta do autor

Em 2026-12-23, na branch `docs/panel-f07-revisao`:

- **Nota 1:** sem ação, como sugerido.
- **Nota 2:** procede. Nos próximos PRs em área sensível, o relatório vem antes do merge, e a branch de trabalho entra por *squash*.
- **Nota 3:** painel atualizado.
- **Ressalva sobre a independência:** o mantenedor pediu outra revisão, por uma sessão nova, também sem achados ([relatório](2026-12-23-fix-web-refresh-race-deadline-2.md)).
