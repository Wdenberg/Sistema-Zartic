import './styles/styles.css';
import './styles/internal.css';
import './styles/processes.css';
import './styles/recruitment.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { request } from './api/client.ts';
import { App } from './app/App.tsx';
import { installLegacyApiBridge } from './legacy/api-bridge.ts';

// Antes dos scripts legados, que rodam depois deste módulo (são `defer`, ver index.html).
installLegacyApiBridge(window, { request });

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
