/** Meio caractere (surrogate sem par), que o PostgreSQL não grava. */
const HALF_CHARACTER = /\p{Cs}/gu;
export const wholeCharacters = (text: string) => text.replace(HALF_CHARACTER, '');

/** Corta sem deixar meio emoji no fim. */
export const cut = (text: string, max: number) => wholeCharacters(text.slice(0, max));
