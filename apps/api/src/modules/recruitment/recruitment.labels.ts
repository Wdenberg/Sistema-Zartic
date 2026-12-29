/**
 * Rótulos de vínculo e formação, como na versão Sites (`recruitment.js`). Usados no CSV da triagem (RF-63). A tela tem
 * a sua cópia (`apps/web/src/modules/recruitment/labels.ts`), conferida contra esta por teste. Este arquivo não importa
 * nada, para o teste do front poder lê-lo.
 */

export function stabilityLabel(stability: 0 | 1 | null): string {
  if (stability === 1) return '24+ meses declarados';
  if (stability === 0) return 'Sem vínculo de 24 meses';
  return 'Períodos a confirmar';
}

export function educationLabel(education: 0 | 1 | 2 | null): string {
  if (education === 2) return 'Superior concluído';
  if (education === 1) return 'Superior cursando';
  if (education === 0) return 'Sem superior ativo informado';
  return 'Formação a confirmar';
}
