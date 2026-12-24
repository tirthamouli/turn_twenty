import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

const COI_RELOAD_FLAG = 'turn20_coi_reloaded';

function registerCrossOriginIsolationWorker(): void {
  if (window.crossOriginIsolated) {
    try {
      window.sessionStorage.removeItem(COI_RELOAD_FLAG);
    } catch {
      // Ignore restricted storage environments.
    }
    return;
  }

  if (
    !window.isSecureContext ||
    window.location.protocol !== 'https:' ||
    !('serviceWorker' in navigator)
  ) {
    return;
  }

  let alreadyReloaded = false;
  try {
    alreadyReloaded = window.sessionStorage.getItem(COI_RELOAD_FLAG) === '1';
  } catch {
    // Skip auto-reload if sessionStorage is unavailable so reload loops are impossible.
    return;
  }

  const triggerSingleReload = (): void => {
    if (alreadyReloaded) {
      return;
    }
    alreadyReloaded = true;
    try {
      window.sessionStorage.setItem(COI_RELOAD_FLAG, '1');
    } catch {
      return;
    }
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', triggerSingleReload, {
    once: true,
  });

  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  const swUrl = `${base}coi-serviceworker.js`;

  void navigator.serviceWorker
    .register(swUrl, { scope: base })
    .then((registration) => {
      if (registration.active !== null && navigator.serviceWorker.controller === null) {
        triggerSingleReload();
      }
    })
    .catch(() => {
      // Non-fatal: Fast Kociemba solver continues working without cross-origin isolation.
    });
}

registerCrossOriginIsolationWorker();

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Root mount element #root was not found.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
