import { useMemo, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { hasScope, type Me } from '../auth/session.ts';
import { Brand } from '../components/Brand.tsx';
import { Icon } from '../components/Icon.tsx';
import { ModuleLink } from './ModuleLink.tsx';
import { moduleOfPath, NAV_ITEMS } from './nav.ts';
import type { ShellContext } from './shell-context.ts';
import { UserMenu } from './UserMenu.tsx';

/**
 * Shell em React (ADR-013 §2.3): menu lateral por escopo, cabeçalho com o menu do usuário e, na área de conteúdo, a
 * tela da rota (`Outlet`): um módulo migrado em `/<módulo>` ou as telas legadas em `/` (`LegacyRoute`). O menu mostra
 * só o que o usuário pode ver (`<módulo>:view`); a API continua sendo a autoridade. A página atual vem do caminho; em
 * `/`, do legado, que decide a página pelo fragmento.
 */
export function Shell({ me }: { me: Me }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [legacyPage, setLegacyPage] = useState<string | null>(null);
  const { pathname } = useLocation();
  const page = moduleOfPath(pathname) ?? (pathname === '/' ? legacyPage : null);
  const items = NAV_ITEMS.filter((item) => hasScope(me.scopes, item.id));
  const current = NAV_ITEMS.find((item) => item.id === page);
  const context = useMemo<ShellContext>(() => ({ me, setLegacyPage }), [me]);

  return (
    <>
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'} id="sidebar">
        <Brand />
        <div className="side-label">GESTÃO INTERNA</div>
        <nav className="nav" aria-label="Principal">
          {items.map((item) => (
            <ModuleLink
              key={item.id}
              id={item.id}
              className={item.id === page ? 'active' : undefined}
              current={item.id === page}
              onClick={() => setMenuOpen(false)}
            >
              <Icon name={item.icon} size={18} /> {item.label}
            </ModuleLink>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="support-card">
            <Icon name="shield" size={22} />
            <strong>O cliente segue no AuvoDesk.</strong>
            <p>O Zartic 360° reúne sua operação e prepara a prestação de contas.</p>
          </div>
          <div className="private-label">
            <Icon name="lock" size={12} /> Restrito à equipe
          </div>
        </div>
      </aside>
      <button type="button" className={menuOpen ? 'drawer-scrim open' : 'drawer-scrim'} aria-label="Fechar menu" onClick={() => setMenuOpen(false)} />
      <div className="shell">
        <header className="topbar">
          <div className="header-controls">
            <button
              type="button"
              className="icon-btn mobile-menu"
              aria-label="Abrir menu"
              aria-controls="sidebar"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
            >
              <Icon name="menu" size={20} />
            </button>
            <span className="mobile-wordmark">
              ZARTIC <span className="wordmark-accent">360°</span>
            </span>
            {current && (
              <div className="crumb">
                Gestão interna <Icon name="chevron" size={11} /> <strong>{current.label}</strong>
              </div>
            )}
          </div>
          <div className="top-actions">
            <UserMenu me={me} />
          </div>
        </header>
        <main className="main" id="main">
          <Outlet context={context} />
        </main>
      </div>
    </>
  );
}
