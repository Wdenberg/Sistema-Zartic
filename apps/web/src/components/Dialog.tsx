import { useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/**
 * Diálogo modal (`<dialog>` nativo, aberto com `showModal()`): o navegador prende o foco dentro dele, deixa o resto da
 * página inerte e fecha com Esc. Quem usa monta o diálogo para abrir e desmonta para fechar: Esc, o botão "Fechar
 * janela" e o clique fora chamam `onClose`, e o estado continua com quem chamou.
 *
 * Ao fechar, o foco volta ao elemento que abriu a janela (o botão do cartão, por exemplo), para quem usa teclado não
 * perder o lugar na página. O efeito é de layout: na desmontagem, o React o limpa antes de tirar o `<dialog>` do
 * documento, e um `<dialog>` modal tirado do documento aberto manda o foco para o `<body>`.
 */
export function Dialog({
  title,
  subtitle,
  onClose,
  children,
  footer,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      // Se quem abriu saiu da página (o cartão de um convite cancelado), o foco fica com o navegador.
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // O clique no fundo escurecido chega ao próprio <dialog>, fora da caixa dele.
  function onBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) onClose();
  }

  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={onBackdrop}
    >
      <header className="modal-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="icon-btn" aria-label="Fechar janela" onClick={onClose}>
          <Icon name="close" size={20} />
        </button>
      </header>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </dialog>
  );
}
