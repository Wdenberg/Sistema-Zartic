import { vi } from 'vitest';

/**
 * O jsdom não implementa `showModal()` nem `close()` do `<dialog>` (só o `open`). Para os testes de componente: abrir
 * marca `open` e, como o navegador, leva o foco para o primeiro elemento focável da janela; fechar desmarca e dispara
 * `close`. Foco preso e Esc são do navegador; o E2E cobre.
 */
export function installDialogPolyfill() {
  const proto = HTMLDialogElement.prototype;
  if (!('showModal' in proto)) {
    Object.defineProperty(proto, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
        this.querySelector<HTMLElement>('[autofocus], button, input, select, textarea, a[href]')?.focus();
      },
    });
  }
  if (!('close' in proto)) {
    Object.defineProperty(proto, 'close', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      },
    });
  }
}

/** Área de transferência falsa (o jsdom não tem `navigator.clipboard`). */
export function stubClipboard() {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  return writeText;
}
