/**
 * Ícones do código novo, com os mesmos caminhos SVG de `public/legacy/icons.js` (ADR-013 §2.2). O mapa cresce com cada
 * módulo migrado; o `icons.js` sai quando o último módulo legado que o usa migrar.
 */
const PATHS = {
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  ticket: 'M4 5h16v5a2 2 0 0 0 0 4v5H4v-5a2 2 0 0 0 0-4z M15 5v2m0 3v2m0 3v4',
  book: 'M12 5C8 2 3 3 3 3v16s5-1 9 2c4-3 9-2 9-2V3s-5-1-9 2z M12 5v16',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  chevron: 'm9 5 7 7-7 7',
  alert: 'm12 3 10 18H2z M12 9v5m0 3v.1',
  lock: 'M6 10h12v11H6z M8 10V6a4 4 0 0 1 8 0v4',
  shield: 'M12 2 3 5v7c0 6 9 10 9 10s9-4 9-10V5z m-4 9 3 3 5-6',
  menu: 'M3 6h18M3 12h18M3 18h18',
  logout: 'M9 3H3v18h6 M9 12h12m-4-4 4 4-4 4',
  building: 'M4 22V5l8-3 8 3v17 M9 22v-5h6v5 M8 7h1m6 0h1M8 11h1m6 0h1',
  info: 'M12 11v6m0-10v.1 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  calendar: 'M3 5h18v16H3z M7 2v6m10-6v6M3 11h18',
  edit: 'M16 3l5 5-12 12H4v-5z M14 5l5 5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M21 3v6h-6 M3 21v-6h6 M5 7a8 8 0 0 1 14-1l2 3 M3 15l2 3a8 8 0 0 0 14-1',
  clock: 'M12 8v5l3 2 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  circlecheck: 'M21 11v1a9 9 0 1 1-5-8 M21 4 12 13l-3-3',
  close: 'm6 6 12 12M6 18 18 6',
  send: 'm22 2-7 20-4-9-9-4z M22 2 11 13',
  search: 'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
} as const;

export type IconName = keyof typeof PATHS;

/** Ícone decorativo: some para o leitor de tela, e o texto ao lado (ou o `aria-label` do botão) dá o sentido. */
export function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
