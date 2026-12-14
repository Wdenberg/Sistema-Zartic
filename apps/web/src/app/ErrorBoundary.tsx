import { Component, type ReactNode } from 'react';
import { Notice } from '../components/ErrorNotice.tsx';

export const CRASH_MESSAGE = 'Algo deu errado nesta tela. Atualize a página para continuar.';

/** Falha de programação ao desenhar: uma mensagem em PT-BR no lugar da tela branca, sem stack nem texto técnico. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="boot-status">
        <Notice message={CRASH_MESSAGE} requestId={null} />
      </div>
    );
  }
}
