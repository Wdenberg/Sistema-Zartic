/**
 * Baixa um arquivo que já está no navegador: o link temporário sai da página logo depois do clique, e a URL do blob é
 * liberada em seguida.
 */
export function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Baixa um texto gerado na tela como arquivo (modelo de CSV, por exemplo), sem passar pelo servidor. */
export function downloadText(fileName: string, text: string, type = 'text/csv;charset=utf-8'): void {
  downloadBlob(fileName, new Blob([text], { type }));
}
