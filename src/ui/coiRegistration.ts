export const COI_RELOAD_FLAG = 'turn20_coi_reloaded';

export interface CoiRegistrationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CoiServiceWorkerRegistration {
  readonly active: object | null;
}

export interface CoiServiceWorkerContainer {
  readonly controller: object | null;
  addEventListener(
    type: 'controllerchange',
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
  register(
    scriptURL: string,
    options: { readonly scope: string },
  ): Promise<CoiServiceWorkerRegistration>;
}

export interface CoiRegistrationEnv {
  readonly isDev: boolean;
  readonly baseUrl: string;
  readonly crossOriginIsolated: boolean;
  readonly isSecureContext: boolean;
  readonly protocol: string;
  readonly serviceWorker: CoiServiceWorkerContainer | undefined;
  readonly sessionStorage: CoiRegistrationStorage | undefined;
  readonly reload: () => void;
}

export function registerCrossOriginIsolationWorker(
  env: CoiRegistrationEnv,
): Promise<void> {
  if (env.crossOriginIsolated) {
    try {
      env.sessionStorage?.removeItem(COI_RELOAD_FLAG);
    } catch {
      // Ignore restricted storage environments.
    }
    return Promise.resolve();
  }

  if (
    env.isDev ||
    !env.isSecureContext ||
    env.protocol !== 'https:' ||
    env.serviceWorker === undefined ||
    env.sessionStorage === undefined
  ) {
    return Promise.resolve();
  }

  const { sessionStorage, serviceWorker } = env;

  let alreadyReloaded = false;
  try {
    alreadyReloaded = sessionStorage.getItem(COI_RELOAD_FLAG) === '1';
  } catch {
    // Skip auto-reload if sessionStorage is unavailable so reload loops are impossible.
    return Promise.resolve();
  }

  const triggerSingleReload = (): void => {
    if (alreadyReloaded) {
      return;
    }
    alreadyReloaded = true;
    try {
      sessionStorage.setItem(COI_RELOAD_FLAG, '1');
    } catch {
      return;
    }
    env.reload();
  };

  serviceWorker.addEventListener('controllerchange', triggerSingleReload, {
    once: true,
  });

  const base = env.baseUrl.endsWith('/') ? env.baseUrl : `${env.baseUrl}/`;
  const swUrl = `${base}coi-serviceworker.js`;

  return serviceWorker
    .register(swUrl, { scope: base })
    .then((registration) => {
      if (registration.active !== null && serviceWorker.controller === null) {
        triggerSingleReload();
      }
    })
    .catch(() => {
      // Non-fatal: Fast Kociemba solver continues working without cross-origin isolation.
    });
}
