import './styles/fonts.css';
import './styles/styles.css';
import './styles/internal.css';
import './styles/processes.css';
import './styles/recruitment.css';
import './styles/app.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { captureInviteToken } from './auth/invite-token.ts';

// O token do convite sai da barra antes de qualquer outro código ler a URL (o router, por exemplo).
captureInviteToken(window.location, window.history);

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
