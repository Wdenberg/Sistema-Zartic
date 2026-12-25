const WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** Módulo 11 do CNPJ. Cada caractere vale o código ASCII menos 48: vale para o numérico e para o alfanumérico. */
function checkDigit(chars: string): string {
  const weights = WEIGHTS.slice(WEIGHTS.length - chars.length);
  const rest = weights.reduce((sum, weight, i) => sum + (chars.charCodeAt(i) - 48) * weight, 0) % 11;
  return String(rest < 2 ? 0 : 11 - rest);
}

/** Sem pontuação nem espaços, em maiúsculas. */
export const normalizeCnpj = (text: string) => text.replace(/[.\-/\s]/g, '').toUpperCase();

/** CNPJ já normalizado: 12 letras ou números e 2 dígitos verificadores certos. Um só caractere repetido não vale. */
export function isValidCnpj(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || /^(.)\1+$/.test(cnpj)) return false;
  const base = cnpj.slice(0, 12);
  const d1 = checkDigit(base);
  return cnpj.slice(12) === d1 + checkDigit(base + d1);
}
