/** Blocos do modelo de cotação em Excel (RN-168), na ordem da planilha. O nome é o do título de cada bloco. */
export const QUOTE_BLOCKS = {
  cctv: 'Circuito fechado de televisão',
  alarm: 'Sistema de alarme',
  electric_fence: 'Cerca elétrica',
  pedestrian_access: 'Controle de acesso de pedestres',
  vehicle_access: 'Controle de acesso de veículos',
  traffic_light: 'Semáforo',
  guard_tour: 'Bastão de ronda',
} as const;
export type QuoteBlock = keyof typeof QUOTE_BLOCKS;
export const QUOTE_BLOCK_IDS = Object.keys(QUOTE_BLOCKS) as [QuoteBlock, ...QuoteBlock[]];
