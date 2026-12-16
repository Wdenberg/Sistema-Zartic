/**
 * URL vinda de dado para um `href` (ADR-013 §2.7; evidências do relatório, RN-32): só endereço absoluto `https:`,
 * como a API exige ao gravar. Qualquer outro esquema (`javascript:`, `data:`, `http:`), endereço relativo ou texto que
 * não é URL → `null`, e a tela mostra o texto sem link. O link sai com `rel="noopener noreferrer"`.
 */
export function safeExternalUrl(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  return url.protocol === 'https:' && url.hostname !== '' ? url.href : null;
}
