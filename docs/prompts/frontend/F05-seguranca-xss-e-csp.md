# F05 — Segurança do front: XSS e CSP

**Pré-requisitos:** F04 de pelo menos um módulo
**Leitura obrigatória do agente:** ADR-005, ADR-013; `AGENTS.md` §2.1

---

## Prompt

1. **Inventário:** liste todo uso de `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, atributos `on*=` em strings HTML e `href`/`src` montados com dados. Classifique cada um como seguro (constante ou só com `esc()`) ou risco.
2. **Corrija os riscos:**
   - dados vão para `textContent` ou para o template seguro do ADR-013 (JSX escapa por padrão; no legado, `esc()` obrigatório em **todo** dado);
   - URLs de evidências (RN-32) aceitas só com `https:`, renderizadas com `rel="noopener noreferrer"`;
   - remova handlers inline e troque por `addEventListener`/delegação.
3. **Lint:** regra que proíbe `innerHTML` fora de um helper aprovado (`no-restricted-properties` ou plugin equivalente) e `dangerouslySetInnerHTML` sem comentário de justificativa.
4. **CSP no Caddy** (`deploy/Caddyfile`), testando em modo `Content-Security-Policy-Report-Only` antes de aplicar: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. Registre no resumo as exceções necessárias e por quê.
5. Garanta que nenhum dado sensível vai para `localStorage`. Só preferências de UI são permitidas.

### Testes
Teste automatizado que injeta `<img src=x onerror=alert(1)>` em nome de cliente, observação de revisão e nome de arquivo, e verifica que nada executa.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.

---

## Relatório de entrega (2026-12-21, `feat/web-xss-csp`)

### 1. Resumo
- **CSP aplicada pelo Caddy** às respostas do front, sem `'unsafe-inline'` nem `'unsafe-eval'`. A política é a do ADR-013 §2.7 (a do prompt, mais `object-src 'none'` e `font-src 'self'`), escrita em `apps/web/csp.ts`; um teste confere que o `deploy/Caddyfile` traz o mesmo texto.
- **Modo de teste (errata E4 do ADR-013, decisão do mantenedor):** o E2E roda contra o build (`vite preview`) com essa política e reprova qualquer violação registrada pelo navegador. O Caddy já sai com ela aplicada, sem *Report-Only*, porque antes do corte não há produção para observar.
- **Exceções necessárias:** nenhuma. Para isso:
  - as fontes passaram a ser servidas pelo próprio app, sem o Google Fonts;
  - os scripts e estilos inline dos questionários foram para arquivos;
  - o app React já era só JSX.
- **Lint:** o ESLint recusa `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, URL `javascript:` e `dangerouslySetInnerHTML`.
- **Armazenamento local:** o rascunho do questionário financeiro (nome e respostas) saiu do `localStorage` e foi para o `sessionStorage` da aba (decisão do mantenedor).
- **Teste:** `<img src=x onerror=alert(1)>` no nome de cliente, na observação de revisão e no nome de anexo aparece como texto, sem executar.

**Inventário** (item 1 do prompt; o código React não tem nenhum dos padrões procurados):

| Onde | Uso | Classificação |
|---|---|---|
| `public/questionarios/form.js` | 1 `innerHTML` (questões do catálogo) | Seguro: todo texto passa por `esc()`, e os nomes dos campos são fixos |
| `public/questionarios/financeiro.js` | 2 `innerHTML` (etapas e questões) | Seguro: rótulos constantes, ids do banco de questões do próprio arquivo, texto e resposta com `esc()`, e a ordem salva só escolhe entre as opções existentes |
| Os dois questionários | `<style>` e `<script>` inline | Risco para a CSP: foram para `form.css`, `financeiro.css` e `financeiro.js`. O bloco `<script type="application/json">` do banco de questões fica: é dado, não é executado |
| Os dois questionários | handlers `on*=` em HTML | Nenhum. O `financeiro.js` usa `elemento.onclick = …` no script, o que a CSP permite |
| `href` vindo de dado | `CandidateDialog`, `ReportAppendix` e `QuestionnairesPanel` | Seguro: `safeExternalUrl()` (só `https:`) ou caminho interno `/questionarios/`, com `rel="noopener noreferrer"` |
| `localStorage` | O rascunho do `financeiro.js` | Risco (dado pessoal): passou para o `sessionStorage` |
| `src/styles/styles.css` | `@import` do Google Fonts | Risco para a CSP: as fontes agora são locais |

### 2. Arquivos
- **Criados:**
  - `apps/web/csp.ts`;
  - `apps/web/src/styles/fonts.css`, `apps/web/src/assets/fonts/*.woff2` (4) e `OFL-*.txt` (2);
  - `apps/web/public/questionarios/form.css`, `financeiro.css` e `financeiro.js`;
  - `apps/web/tests/csp.test.ts`;
  - `apps/web/e2e/fixtures.ts` e `apps/web/e2e/security.spec.ts`;
  - `docs/changelog/unreleased/feat-web-xss-csp.md`.
- **Alterados:**
  - `deploy/Caddyfile`;
  - `apps/web/vite.config.ts`, `tsconfig.node.json`, `eslint.config.js`, `playwright.config.ts` e `README.md`;
  - `apps/web/src/main.tsx`, `src/styles/styles.css` e `internal.css` (fonte de reserva da Manrope);
  - `apps/web/public/questionarios/index.html` e `financeiro.html`;
  - os 8 `apps/web/e2e/*.spec.ts`, que agora importam `test` de `./fixtures.ts`;
  - `SPEC.md` (RNF-15), `docs/spec/recrutamento.md` e `docs/ADR/013-estrategia-frontend.md` (errata E4) com `docs/ADR/README.md`.

### 3. Decisões fora da documentação
- **Rascunho do FIN-2 no `sessionStorage`** (mantenedor, 2026-12-21): some ao fechar a aba. O rascunho antigo do `localStorage` é apagado ao abrir a página. Os textos "neste navegador" viraram "nesta aba". Está em `docs/spec/recrutamento.md`.
- **CSP testada no E2E e aplicada direto** (mantenedor, 2026-12-21): errata E4 do ADR-013. A política não muda, só onde ela é testada.
- **Política só nas respostas do front:** a API continua com a própria (helmet, `default-src 'none'`). Por isso o cabeçalho fica no trecho de arquivos estáticos do Caddyfile.
- **Fontes:** os arquivos woff2 variáveis do Fontsource (`@fontsource-variable/dm-sans` 5.3.1 e `manrope` 5.3.2) entram copiados no repositório, sem virar dependência. São só o estilo normal e os recortes latin e latin-ext, o que o Google Fonts carregava (cerca de 93 KiB; o latin-ext só baixa quando a página tem um caractere dele).
- **Fonte de reserva:** a `Manrope` ganhou `system-ui, sans-serif` onde não tinha (item do painel "Fonte da marca no celular").
- **Guarda da CSP no E2E:** lê o console do navegador em todos os contextos criados no teste, porque os cenários abrem as próprias sessões com `browser.newContext()`. Testei a guarda ao contrário: com o `@import` externo de volta, o E2E falhou com "violações da CSP".
- **Lista de exceções do `innerHTML`:** o ESLint não lê o `public/`. A lista (os dois questionários, com 1 e 2 usos) fica em `tests/csp.test.ts` e só pode diminuir.
- **`no-script-url` desligada nos testes:** eles mandam `javascript:` como entrada que o app precisa recusar.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- N/A typecheck, lint e test da API: nenhum arquivo da API mudou.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 46 arquivos, 463 testes;
  - `build` ok e `bundle:check` ok (vendor 90,9 KiB).
- ✅ E2E: 28 de 28 contra o build com a CSP, com o cenário novo de XSS.
- ✅ `caddy validate` no Caddyfile.
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova: as fontes são arquivos com licença OFL, sem pacote.

**Segurança**
- N/A `config.access` e `organization_id`: nenhuma rota nem consulta nova.
- ✅ Nenhum segredo em resposta, log, URL ou teste; o teste usa dados fictícios.
- ✅ CSP, CSRF, CORS e cookies: a CSP ficou mais restrita, e nada foi afrouxado.
- N/A validação por Zod: nenhuma entrada nova na API.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A schemas da API: nenhuma mudança de contrato.
- ✅ Especificação atualizada: `SPEC.md` (RNF-15) e `docs/spec/recrutamento.md`, com o fragmento `docs/changelog/unreleased/feat-web-xss-csp.md`.
- ✅ ADR: errata E4 no ADR-013 (status e índice atualizados). O texto aceito ficou intocado, só com o marcador.
- N/A `.env.example`: nenhuma variável nova.

**Operação**
- N/A auditoria, métricas e cache: nada de backend.

### 5. Pendências e riscos
- **Ainda não há job `e2e` na CI.** Ele entra na F07. Até lá, a guarda da CSP só roda no E2E local, mas o `tests/csp.test.ts` (Caddyfile igual a `csp.ts`, nada inline) já roda no job `web`.
- **Trusted Types** (ADR-013 §2.7): o ADR manda avaliar depois do último script legado. Os únicos que montam HTML são os dois questionários. Eles precisariam trocar o `innerHTML` por DOM ou por uma política de Trusted Types antes de `require-trusted-types-for 'script'`.
- **Mudar a política** é editar `csp.ts` e o Caddyfile juntos. O teste falha se só um mudar.
- **Atualizar as fontes** é manual: trocar os arquivos e as versões anotadas em `fonts.css`.
- **`img-src https:`** (política do ADR) aceita imagem de qualquer servidor HTTPS. Hoje o app não mostra imagem externa: as evidências são links.
