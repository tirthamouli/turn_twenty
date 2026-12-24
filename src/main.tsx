import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerCrossOriginIsolationWorker } from './ui/coiRegistration';
import './index.css';

let sessionStorage: Storage | undefined;
try {
  sessionStorage = window.sessionStorage;
} catch {
  // Ignore restricted storage environments.
}

void registerCrossOriginIsolationWorker({
  isDev: import.meta.env.DEV,
  baseUrl: import.meta.env.BASE_URL,
  crossOriginIsolated: window.crossOriginIsolated,
  isSecureContext: window.isSecureContext,
  protocol: window.location.protocol,
  serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
  sessionStorage,
  reload: () => {
    window.location.reload();
  },
});

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Root mount element #root was not found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
