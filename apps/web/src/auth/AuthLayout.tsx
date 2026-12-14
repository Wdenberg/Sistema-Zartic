import type { ReactNode } from 'react';
import { Brand } from '../components/Brand.tsx';

/** Moldura das telas de entrada (`/login`, `/convite`): marca, um cartão com o título e o conteúdo. */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="auth-page">
      <Brand />
      <main className="panel auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title">{title}</h1>
        {subtitle && <p className="auth-subtitle">{subtitle}</p>}
        {children}
      </main>
      <p className="auth-footer">Gestão interna · Acesso restrito à equipe</p>
    </div>
  );
}
