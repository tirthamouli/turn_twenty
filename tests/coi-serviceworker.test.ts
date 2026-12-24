import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  COI_RELOAD_FLAG,
  registerCrossOriginIsolationWorker,
  type CoiRegistrationEnv,
  type CoiServiceWorkerRegistration,
} from '../src/ui/coiRegistration';

const SW_PATH = resolve(process.cwd(), 'public/coi-serviceworker.js');
const SW_SOURCE = readFileSync(SW_PATH, 'utf8');
const ORIGIN = 'https://tirthamouli.github.io';

interface MockRequest {
  readonly url: string;
  readonly cache?: string;
  readonly mode?: string;
}

interface MockResponseLike {
  readonly status: number;
  readonly statusText?: string;
  readonly headers?: HeadersInit;
  readonly body?: BodyInit | null;
}

interface MockExtendableEvent {
  waitUntil(promise: Promise<unknown>): void;
}

interface MockFetchEvent {
  readonly request: MockRequest;
  respondWith(response: Promise<Response>): void;
}

type InstallListener = () => void;
type ActivateListener = (event: MockExtendableEvent) => void;
type FetchListener = (event: MockFetchEvent) => void;

interface WorkerHarness {
  readonly skipWaiting: ReturnType<typeof vi.fn<() => void>>;
  readonly claim: ReturnType<typeof vi.fn<() => Promise<void>>>;
  readonly fetchMock: ReturnType<typeof vi.fn<(req: MockRequest) => Promise<Response | MockResponseLike>>>;
  readonly consoleError: ReturnType<typeof vi.fn<(...args: unknown[]) => void>>;
  dispatchInstall(): void;
  dispatchActivate(): MockExtendableEvent & { readonly waited: Promise<unknown>[] };
  dispatchFetch(request: MockRequest): {
    readonly intercepted: boolean;
    readonly responsePromise: Promise<Response> | undefined;
  };
}

function loadServiceWorkerHarness(): WorkerHarness {
  const listeners = new Map<string, ((event?: unknown) => void)[]>();
  const skipWaiting = vi.fn<() => void>();
  const claim = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const fetchMock = vi.fn<(req: MockRequest) => Promise<Response | MockResponseLike>>();
  const consoleError = vi.fn<(...args: unknown[]) => void>();

  const selfMock = {
    location: { origin: ORIGIN },
    skipWaiting,
    clients: { claim },
    addEventListener(type: string, listener: (event?: unknown) => void): void {
      const existing = listeners.get(type) ?? [];
      existing.push(listener);
      listeners.set(type, existing);
    },
  };

  runInNewContext(SW_SOURCE, {
    self: selfMock,
    fetch: fetchMock,
    URL,
    Headers,
    Response,
    console: { error: consoleError },
  });

  return {
    skipWaiting,
    claim,
    fetchMock,
    consoleError,
    dispatchInstall(): void {
      for (const listener of listeners.get('install') ?? []) {
        (listener as InstallListener)();
      }
    },
    dispatchActivate() {
      const waited: Promise<unknown>[] = [];
      const event: MockExtendableEvent & { readonly waited: Promise<unknown>[] } = {
        waited,
        waitUntil(promise: Promise<unknown>): void {
          waited.push(promise);
        },
      };
      for (const listener of listeners.get('activate') ?? []) {
        (listener as ActivateListener)(event);
      }
      return event;
    },
    dispatchFetch(request: MockRequest) {
      let intercepted = false;
      let responsePromise: Promise<Response> | undefined;
      const event: MockFetchEvent = {
        request,
        respondWith(promise: Promise<Response>): void {
          intercepted = true;
          responsePromise = promise;
        },
      };
      for (const listener of listeners.get('fetch') ?? []) {
        (listener as FetchListener)(event);
      }
      return { intercepted, responsePromise };
    },
  };
}

interface MockStorage {
  readonly data: Map<string, string>;
  readonly getItem: ReturnType<typeof vi.fn<(key: string) => string | null>>;
  readonly setItem: ReturnType<typeof vi.fn<(key: string, value: string) => void>>;
  readonly removeItem: ReturnType<typeof vi.fn<(key: string) => void>>;
}

function createMemoryStorage(initial?: Record<string, string>): MockStorage {
  const data = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    data,
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      data.delete(key);
    }),
  };
}

interface MockServiceWorkerContainer {
  readonly controller: object | null;
  readonly register: ReturnType<
    typeof vi.fn<
      (
        scriptURL: string,
        opts: { readonly scope: string },
      ) => Promise<CoiServiceWorkerRegistration>
    >
  >;
  readonly addEventListener: ReturnType<
    typeof vi.fn<
      (
        type: 'controllerchange',
        listener: () => void,
        opts?: { readonly once?: boolean },
      ) => void
    >
  >;
  emitControllerChange: () => void;
}

function createMockServiceWorkerContainer(options?: {
  readonly controller?: object | null;
  readonly registration?: CoiServiceWorkerRegistration;
  readonly rejectRegister?: Error;
}): MockServiceWorkerContainer {
  const listeners: Array<{ listener: () => void; once: boolean }> = [];
  const register = vi.fn<
    (
      scriptURL: string,
      opts: { readonly scope: string },
    ) => Promise<CoiServiceWorkerRegistration>
  >(() =>
    options?.rejectRegister !== undefined
      ? Promise.reject(options.rejectRegister)
      : Promise.resolve(options?.registration ?? { active: null }),
  );
  const addEventListener = vi.fn<
    (
      type: 'controllerchange',
      listener: () => void,
      opts?: { readonly once?: boolean },
    ) => void
  >((_type, listener, opts) => {
    listeners.push({ listener, once: opts?.once === true });
  });

  return {
    controller: options?.controller ?? null,
    addEventListener,
    register,
    emitControllerChange(): void {
      const snapshot = [...listeners];
      for (const entry of snapshot) {
        if (entry.once) {
          const idx = listeners.indexOf(entry);
          if (idx !== -1) {
            listeners.splice(idx, 1);
          }
        }
        entry.listener();
      }
    },
  };
}

describe('public/coi-serviceworker.js', () => {
  it('calls self.skipWaiting() on install and event.waitUntil(self.clients.claim()) on activate', async () => {
    const harness = loadServiceWorkerHarness();

    harness.dispatchInstall();
    expect(harness.skipWaiting).toHaveBeenCalledTimes(1);

    const activateEvent = harness.dispatchActivate();
    expect(harness.claim).toHaveBeenCalledTimes(1);
    expect(activateEvent.waited).toHaveLength(1);
    await Promise.all(activateEvent.waited);
  });

  it.each([
    {
      label: 'HTML document',
      url: `${ORIGIN}/turn_twenty/`,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><title>Turn20</title>',
    },
    {
      label: 'module worker',
      url: `${ORIGIN}/turn_twenty/assets/optimal.worker.js`,
      contentType: 'text/javascript; charset=utf-8',
      body: 'self.onmessage = () => {};',
    },
    {
      label: 'cube48opt3.mjs loader',
      url: `${ORIGIN}/turn_twenty/wasm/cubeopt/cube48opt3.mjs`,
      contentType: 'text/javascript; charset=utf-8',
      body: 'export default function createModule() {}',
    },
    {
      label: 'cube48opt3.wasm binary',
      url: `${ORIGIN}/turn_twenty/wasm/cubeopt/cube48opt3.wasm`,
      contentType: 'application/wasm',
      body: 'wasm-binary-bytes',
    },
  ])(
    'injects COOP/COEP/CORP headers on same-origin /turn_twenty/ $label while preserving status, statusText, headers, and body',
    async ({ url, contentType, body }) => {
      const harness = loadServiceWorkerHarness();
      harness.fetchMock.mockResolvedValueOnce(
        new Response(body, {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': contentType, 'X-Custom': 'kept' },
        }),
      );

      const result = harness.dispatchFetch({ url, cache: 'default', mode: 'cors' });
      expect(result.intercepted).toBe(true);
      expect(result.responsePromise).toBeDefined();

      const response = await result.responsePromise;
      expect(response?.status).toBe(200);
      expect(response?.statusText).toBe('OK');
      expect(response?.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
      expect(response?.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
      expect(response?.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
      expect(response?.headers.get('Content-Type')).toBe(contentType);
      expect(response?.headers.get('X-Custom')).toBe('kept');
      expect(await response?.text()).toBe(body);
    },
  );

  it('does not intercept cross-origin requests', () => {
    const harness = loadServiceWorkerHarness();

    const result = harness.dispatchFetch({
      url: 'https://cdn.example.com/library.js',
      cache: 'default',
      mode: 'cors',
    });

    expect(result.intercepted).toBe(false);
    expect(harness.fetchMock).not.toHaveBeenCalled();
  });

  it('does not intercept only-if-cached requests with mode !== same-origin', () => {
    const harness = loadServiceWorkerHarness();

    for (const mode of ['cors', 'no-cors', 'navigate']) {
      const result = harness.dispatchFetch({
        url: `${ORIGIN}/turn_twenty/index.html`,
        cache: 'only-if-cached',
        mode,
      });
      expect(result.intercepted).toBe(false);
    }
    expect(harness.fetchMock).not.toHaveBeenCalled();
  });

  it('intercepts only-if-cached requests when mode is same-origin', async () => {
    const harness = loadServiceWorkerHarness();
    harness.fetchMock.mockResolvedValueOnce(
      new Response('cached', { status: 200, statusText: 'OK' }),
    );

    const result = harness.dispatchFetch({
      url: `${ORIGIN}/turn_twenty/index.html`,
      cache: 'only-if-cached',
      mode: 'same-origin',
    });

    expect(result.intercepted).toBe(true);
    const response = await result.responsePromise;
    expect(response?.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    expect(await response?.text()).toBe('cached');
  });

  it('returns status === 0 opaque / opaqueredirect responses unmodified', async () => {
    const harness = loadServiceWorkerHarness();
    const opaqueResponse: MockResponseLike = {
      status: 0,
      statusText: '',
      headers: {},
      body: null,
    };
    harness.fetchMock.mockResolvedValueOnce(opaqueResponse);

    const result = harness.dispatchFetch({
      url: `${ORIGIN}/turn_twenty/redirect-probe`,
      cache: 'default',
      mode: 'navigate',
    });

    expect(result.intercepted).toBe(true);
    const response = await result.responsePromise;
    expect(response).toBe(opaqueResponse);
  });

  it.each([204, 205, 304])(
    'reconstructs HTTP %i responses with a null body and COOP/COEP/CORP headers',
    async (status) => {
      const harness = loadServiceWorkerHarness();
      harness.fetchMock.mockResolvedValueOnce({
        status,
        statusText: `Status ${String(status)}`,
        headers: { 'Cache-Control': 'max-age=60' },
        // Deliberately non-null body to prove the SW drops it instead of throwing in new Response().
        body: 'must-be-ignored',
      });

      const result = harness.dispatchFetch({
        url: `${ORIGIN}/turn_twenty/wasm/cubeopt/cube48opt3.wasm`,
        cache: 'default',
        mode: 'same-origin',
      });

      expect(result.intercepted).toBe(true);
      const response = await result.responsePromise;
      expect(response?.status).toBe(status);
      expect(response?.body).toBeNull();
      expect(response?.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
      expect(response?.headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
      expect(response?.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
      expect(response?.headers.get('Cache-Control')).toBe('max-age=60');
    },
  );

  it('logs and rethrows upstream fetch failures', async () => {
    const harness = loadServiceWorkerHarness();
    const networkError = new Error('network down');
    harness.fetchMock.mockRejectedValueOnce(networkError);

    const result = harness.dispatchFetch({
      url: `${ORIGIN}/turn_twenty/wasm/cubeopt/cube48opt3.wasm`,
      cache: 'default',
      mode: 'same-origin',
    });

    expect(result.intercepted).toBe(true);
    await expect(result.responsePromise).rejects.toThrow('network down');
    expect(harness.consoleError).toHaveBeenCalledWith(
      '[turn20/coi-sw] Fetch failed:',
      networkError,
    );
  });
});

describe('registerCrossOriginIsolationWorker', () => {
  function baseEnv(overrides: Partial<CoiRegistrationEnv> = {}): CoiRegistrationEnv {
    return {
      isDev: false,
      baseUrl: '/turn_twenty/',
      crossOriginIsolated: false,
      isSecureContext: true,
      protocol: 'https:',
      serviceWorker: createMockServiceWorkerContainer(),
      sessionStorage: createMemoryStorage(),
      reload: vi.fn<() => void>(),
      ...overrides,
    };
  }

  it('is a no-op and clears the reload guard key when already crossOriginIsolated', async () => {
    const storage = createMemoryStorage({ [COI_RELOAD_FLAG]: '1' });
    const serviceWorker = createMockServiceWorkerContainer();
    const reload = vi.fn<() => void>();

    await registerCrossOriginIsolationWorker(
      baseEnv({ crossOriginIsolated: true, sessionStorage: storage, serviceWorker, reload }),
    );

    expect(storage.removeItem).toHaveBeenCalledWith(COI_RELOAD_FLAG);
    expect(storage.data.has(COI_RELOAD_FLAG)).toBe(false);
    expect(serviceWorker.register).not.toHaveBeenCalled();
    expect(serviceWorker.addEventListener).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it('swallows sessionStorage.removeItem errors when already crossOriginIsolated', async () => {
    const storage = createMemoryStorage();
    storage.removeItem.mockImplementation(() => {
      throw new Error('storage blocked');
    });

    await expect(
      registerCrossOriginIsolationWorker(
        baseEnv({ crossOriginIsolated: true, sessionStorage: storage }),
      ),
    ).resolves.toBeUndefined();
  });

  it.each([
    { label: 'isDev is true', overrides: { isDev: true } },
    { label: 'serviceWorker is absent', overrides: { serviceWorker: undefined } },
    { label: 'not a secure context', overrides: { isSecureContext: false } },
    { label: 'non-https protocol', overrides: { protocol: 'http:' } },
    { label: 'sessionStorage is unavailable', overrides: { sessionStorage: undefined } },
  ])('is a no-op when $label', async ({ overrides }) => {
    const defaultServiceWorker = createMockServiceWorkerContainer();
    const serviceWorker =
      'serviceWorker' in overrides ? overrides.serviceWorker : defaultServiceWorker;
    const reload = vi.fn<() => void>();

    await registerCrossOriginIsolationWorker(baseEnv({ ...overrides, serviceWorker, reload }));

    expect(defaultServiceWorker.register).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it.each([
    { baseUrl: '/turn_twenty/', expectedUrl: '/turn_twenty/coi-serviceworker.js', expectedScope: '/turn_twenty/' },
    { baseUrl: '/turn_twenty', expectedUrl: '/turn_twenty/coi-serviceworker.js', expectedScope: '/turn_twenty/' },
    { baseUrl: '/', expectedUrl: '/coi-serviceworker.js', expectedScope: '/' },
  ])(
    'registers $expectedUrl scoped to $expectedScope in prod when not isolated',
    async ({ baseUrl, expectedUrl, expectedScope }) => {
      const serviceWorker = createMockServiceWorkerContainer();

      await registerCrossOriginIsolationWorker(baseEnv({ baseUrl, serviceWorker }));

      expect(serviceWorker.register).toHaveBeenCalledWith(expectedUrl, { scope: expectedScope });
    },
  );

  it('reloads once and sets the reload guard when controllerchange fires', async () => {
    const storage = createMemoryStorage();
    const serviceWorker = createMockServiceWorkerContainer({ registration: { active: null } });
    const reload = vi.fn<() => void>();

    await registerCrossOriginIsolationWorker(
      baseEnv({ sessionStorage: storage, serviceWorker, reload }),
    );

    expect(reload).not.toHaveBeenCalled();
    expect(storage.data.get(COI_RELOAD_FLAG)).toBeUndefined();

    serviceWorker.emitControllerChange();
    serviceWorker.emitControllerChange();

    expect(storage.setItem).toHaveBeenCalledWith(COI_RELOAD_FLAG, '1');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads once when registration is already active without a controller', async () => {
    const storage = createMemoryStorage();
    const serviceWorker = createMockServiceWorkerContainer({
      controller: null,
      registration: { active: {} },
    });
    const reload = vi.fn<() => void>();

    await registerCrossOriginIsolationWorker(
      baseEnv({ sessionStorage: storage, serviceWorker, reload }),
    );
    serviceWorker.emitControllerChange();

    expect(storage.setItem).toHaveBeenCalledWith(COI_RELOAD_FLAG, '1');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload again when the reload guard flag is already set', async () => {
    const storage = createMemoryStorage({ [COI_RELOAD_FLAG]: '1' });
    const serviceWorker = createMockServiceWorkerContainer({
      controller: null,
      registration: { active: {} },
    });
    const reload = vi.fn<() => void>();

    await registerCrossOriginIsolationWorker(
      baseEnv({ sessionStorage: storage, serviceWorker, reload }),
    );
    serviceWorker.emitControllerChange();

    expect(reload).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('gracefully swallows sessionStorage.getItem, setItem, and SW registration failures', async () => {
    const throwingGet = createMemoryStorage();
    throwingGet.getItem.mockImplementation(() => {
      throw new Error('blocked get');
    });
    const sw1 = createMockServiceWorkerContainer();
    const reload1 = vi.fn<() => void>();
    await expect(
      registerCrossOriginIsolationWorker(
        baseEnv({ sessionStorage: throwingGet, serviceWorker: sw1, reload: reload1 }),
      ),
    ).resolves.toBeUndefined();
    expect(sw1.register).not.toHaveBeenCalled();
    expect(reload1).not.toHaveBeenCalled();

    const throwingSet = createMemoryStorage();
    throwingSet.setItem.mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    const sw2 = createMockServiceWorkerContainer({ registration: { active: {} } });
    const reload2 = vi.fn<() => void>();
    await expect(
      registerCrossOriginIsolationWorker(
        baseEnv({ sessionStorage: throwingSet, serviceWorker: sw2, reload: reload2 }),
      ),
    ).resolves.toBeUndefined();
    expect(reload2).not.toHaveBeenCalled();

    const rejectingSw = createMockServiceWorkerContainer({
      rejectRegister: new Error('register failed'),
    });
    const reload3 = vi.fn<() => void>();
    await expect(
      registerCrossOriginIsolationWorker(
        baseEnv({ serviceWorker: rejectingSw, reload: reload3 }),
      ),
    ).resolves.toBeUndefined();
    expect(reload3).not.toHaveBeenCalled();
  });
});
