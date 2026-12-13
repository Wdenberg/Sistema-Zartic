import './styles/styles.css';
import './styles/internal.css';
import './styles/processes.css';
import './styles/recruitment.css';
import './styles/app.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { request } from './api/client.ts';
import { App } from './app/App.tsx';
import { captureInviteToken } from './auth/invite-token.ts';
import { installLegacyApiBridge } from './legacy/api-bridge.ts';
import { installLegacySessionBridge } from './legacy/session-bridge.ts';

// O token do convite sai da barra antes de qualquer outro código ler a URL (router e scripts legados).
captureInviteToken(window.location, window.history);

// As pontes vêm antes dos scripts legados, que rodam depois deste módulo (são `defer`, ver index.html).
installLegacyApiBridge(window, { request });
installLegacySessionBridge(window);

function start() {
  const container = document.getElementById('root');
  if (!container) return;
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

// Os scripts `defer` (os legados) e os módulos rodam na ordem do documento, todos antes do DOMContentLoaded: quando ele
// dispara, a função de montagem do legado (`window.ZarticLegacyMount`) já existe para o `LegacyHost`.
if (document.readyState === 'complete') start();
else document.addEventListener('DOMContentLoaded', start, { once: true });
