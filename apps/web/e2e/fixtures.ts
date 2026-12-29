import { test as base, expect, type BrowserContext } from '@playwright/test';

/**
 * `test` dos cenários E2E (F05): o mesmo do Playwright, mais a guarda da CSP. O front roda pelo build com a política de
 * produção (csp.ts, no `vite preview`), e o navegador registra no console toda violação ("Refused to …  because it
 * violates the following Content Security Policy directive"). Qualquer uma, em qualquer página, reprova o teste.
 *
 * Os cenários abrem as próprias sessões com `browser.newContext()` (uma por perfil), então a guarda acompanha os
 * contextos criados durante o teste, além do `context` padrão.
 */
const CSP_VIOLATION = /Content[- ]Security[- ]Policy/i;

export const test = base.extend<{ cspGuard: void }>({
  cspGuard: [
    async ({ browser }, use) => {
      const violations: string[] = [];
      const watch = (context: BrowserContext) => {
        context.on('console', (message) => {
          if (CSP_VIOLATION.test(message.text())) violations.push(`${message.page()?.url() ?? '?'}: ${message.text()}`);
        });
      };
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...args) => {
        const context = await newContext(...args);
        watch(context);
        return context;
      };
      browser.contexts().forEach(watch);
      try {
        await use();
      } finally {
        browser.newContext = newContext;
      }
      expect(violations, 'violações da CSP').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
