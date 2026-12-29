/**
 * Iniciais das duas primeiras palavras de um nome, em maiúsculas, para o avatar e o logo da tabela ("Ana Souza" → "AS").
 * Espaços repetidos e nas pontas não contam. Nome vazio → texto vazio.
 */
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
