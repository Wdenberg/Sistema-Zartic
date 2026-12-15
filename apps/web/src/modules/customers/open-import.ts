/**
 * Estado de navegação que abre a importação ao chegar em Clientes: o "Importar clientes" de Integrações leva direto à
 * janela de importação. Vai no `state` do histórico, fora da URL, e a tela o apaga ao abrir: voltar ou recarregar não
 * abre a janela de novo.
 */
export const OPEN_IMPORT_STATE = { openImport: true } as const;

export function wantsImport(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as { openImport?: unknown }).openImport === true;
}
