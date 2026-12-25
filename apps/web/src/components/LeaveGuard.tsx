import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Dialog } from './Dialog.tsx';

/**
 * Confirmação ao sair com alterações pendentes. O `useBlocker` do React Router só existe no modo de dados, que custa mais
 * 18 KiB (ADR-013 §2.6), então cada saída é tratada aqui:
 * - fechar ou recarregar: o aviso do navegador;
 * - link do app (menu, "voltar" da tela): o clique para no documento, antes do router;
 * - botão Voltar: a primeira alteração repete o endereço no histórico, com uma marca. Voltar cai no mesmo endereço, sem
 *   a marca, e a tela continua montada. Sem nada pendente, segue para a página anterior.
 */
export function LeaveGuard({
  when,
  title = 'Sair sem salvar?',
  message = 'As alterações que você ainda não salvou serão perdidas.',
  stayLabel = 'Continuar editando',
  leaveLabel = 'Sair sem salvar',
  follow = false,
}: {
  when: boolean;
  title?: string;
  message?: string;
  stayLabel?: string;
  leaveLabel?: string;
  /** Se `when` acabar com a janela aberta, a saída pedida segue. Sem isto, a janela fecha e a tela fica, para mostrar o resultado. */
  follow?: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [target, setTarget] = useState<string | null>(null);
  const marked = (location.state as { guard?: boolean } | null)?.guard === true;
  const [held, setHeld] = useState(marked);
  if (marked && !held) setHeld(true);
  const wentBack = held && !marked;
  const pushing = useRef(false);
  /** O Voltar parou na janela, à espera da resposta. */
  const asked = useRef(false);
  if (!when && !follow && target !== null) setTarget(null);

  useEffect(() => {
    if (marked) {
      pushing.current = false;
      asked.current = false;
    } else if (wentBack) {
      if (when) asked.current = true;
      else void navigate(asked.current && !follow ? 1 : -1);
    } else if (when && !pushing.current) {
      pushing.current = true;
      void navigate(`${location.pathname}${location.search}`, { state: { ...(location.state as object | null), guard: true } });
    }
  }, [when, follow, marked, wentBack, navigate, location]);

  useEffect(() => {
    if (!when && follow && target !== null) void navigate(target, { replace: true });
  }, [when, follow, target, navigate]);

  useEffect(() => {
    if (!when) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const intercept = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link?.href || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin || (url.hash && url.pathname === window.location.pathname)) return;
      event.preventDefault();
      event.stopPropagation();
      setTarget(`${url.pathname}${url.search}`);
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', intercept, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', intercept, true);
    };
  }, [when]);

  if (!when || (!wentBack && target === null)) return null;

  function stay() {
    setTarget(null);
    if (wentBack) void navigate(1);
  }
  function leave() {
    if (target !== null) void navigate(target, { replace: true });
    else void navigate(-1);
  }

  return (
    <Dialog
      title={title}
      onClose={stay}
      footer={
        <>
          <button type="button" className="button secondary" autoFocus onClick={stay}>
            {stayLabel}
          </button>
          <button type="button" className="button danger" onClick={leave}>
            {leaveLabel}
          </button>
        </>
      }
    >
      <p>{message}</p>
    </Dialog>
  );
}
