/** UUID de versão 1 a 8 e variante RFC 9562, como `z.uuid()` da API (que aceita também o nulo e o máximo, que nenhum registro tem). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** O UUID em minúsculas, se o texto (da URL, por exemplo) for um que a API aceita; senão `null`. */
export function uuidOrNull(value: string | null | undefined): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}
