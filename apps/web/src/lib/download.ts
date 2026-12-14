/**
 * Baixa um texto gerado na tela como arquivo (modelo de CSV, por exemplo), sem passar pelo servidor. O link temporário
 * sai da página logo depois do clique, e a URL do blob é liberada em seguida.
 */
export function downloadText(fileName: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
