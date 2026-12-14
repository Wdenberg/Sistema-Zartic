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
