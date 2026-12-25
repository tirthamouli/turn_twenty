import { describe, expect, it } from 'vitest';
import type {
  FaceletString,
  Rng,
  SolveProgress,
  SolveResult,
  SolverMode,
} from '../src/core';
import {
  applyMoves,
  createClassicPresetCube,
  createSolvedCube,
  formatMoves,
  fromFacelets,
  generateRandomStateCube,
  invertMoves,
  isSolved,
  parseMoves,
  SOLVED_FACELETS,
  toFacelets,
} from '../src/core';
import { createKociembaWorkerHandler } from '../src/solvers/kociemba/kociemba.worker';
import {
  OPTIMAL_DEFAULT_DESKTOP_MEMORY_GB,
  OPTIMAL_MAX_THREADS,
  OPTIMAL_MIN_THREADS,
} from '../src/solvers/optimal/protocol';
import {
  TABLE_CACHE_CHUNKS_STORE,
  TABLE_CACHE_META_STORE,
} from '../src/solvers/optimal/tableCache';
import type {
  OptimalWorkerDependencies,
  OptimalWorkerScope,
} from '../src/solvers/optimal/optimal.worker';
import {
  attachOptimalWorker,
  createOptimalLocateFile,
  createOptimalWorkerHandler,
  resolveOptimalModuleUrl,
} from '../src/solvers/optimal/optimal.worker';
import type {
  Cube48OptModule,
  Cube48OptModuleFactory,
  Cube48OptModuleOptions,
  KociembaWorkerRequest,
  KociembaWorkerResponse,
  OptimalCapabilities,
  OptimalWorkerLike,
  OptimalWorkerRequest,
  OptimalWorkerResponse,
  OrchestratorSolveOptions,
  SolveOptions,
  SolverAdapter,
  SolverCapabilities,
  SolverOrchestratorOptions,
  TableCache,
  WasmTier,
  WorkerLike,
} from '../src/solvers';
import {
  checkOptimalCapabilities,
  createAbortError,
  createIndexedDbTableCache,
  isAbortError,
  KociembaSolverAdapter,
  KociembaSolverError,
  makeTableCacheKey,
  OPTIMAL_MOBILE_MAX_THREADS,
  OPTIMAL_WASM_TIERS,
  OptimalSolverAdapter,
  OptimalSolverError,
  parseCube48OptOutputLine,
  readDefaultIsMobile,
  selectDefaultOptimalThreadCount,
  selectDefaultWasmTier,
  selectOptimalThreadCount,
  SolverOrchestrator,
  TABLE_CACHE_CHUNK_BYTES,
  TABLE_CACHE_DB_NAME,
  TABLE_CACHE_DB_VERSION,
} from '../src/solvers';

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function captureRejectedError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err: unknown) {
    return err;
  }
  throw new Error('Expected promise to reject, but it resolved');
}

async function flushMicrotasks(turns = 8): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function assertBytesEqual(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.byteLength).toBe(expected.byteLength);
  for (let i = 0; i < expected.byteLength; i += 1) {
    expect(actual[i], `Byte mismatch at index ${String(i)}`).toBe(expected[i]);
  }
}

function makeSupportedCaps(
  overrides?: Partial<OptimalCapabilities>,
): OptimalCapabilities {
  return {
    supported: true,
    crossOriginIsolated: true,
    sharedArrayBufferAvailable: true,
    defaultTier: 'cube48opt1',
    hardwareConcurrency: 4,
    deviceMemoryGb: 4,
    ...overrides,
  };
}

function makeUnsupportedCaps(
  reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED' | 'WEBASSEMBLY_UNAVAILABLE' | 'WORKER_UNAVAILABLE' = 'CROSS_ORIGIN_ISOLATION_REQUIRED',
): OptimalCapabilities {
  return {
    supported: false,
    reason,
    crossOriginIsolated: false,
    sharedArrayBufferAvailable: false,
    defaultTier: 'cube48opt1',
    hardwareConcurrency: 4,
  };
}

// ---------------------------------------------------------------------------
// Strictly-typed in-memory fake IndexedDB implementation for T04 & T05
// ---------------------------------------------------------------------------

interface FakeIdbOptions {
  readonly failOpenWith?: DOMException;
  readonly failChunkPutAtIndex?: number;
  readonly chunkPutError?: DOMException;
}

interface FakeIdbStoreState {
  readonly keyPath: string | null;
  readonly records: Map<string, unknown>;
}

interface FakeIdbDatabaseState {
  version: number;
  readonly stores: Map<string, FakeIdbStoreState>;
}

interface FakeIdbRequestLike<T = unknown> {
  result: T | undefined;
  error: DOMException | null;
  onsuccess: ((event: { readonly target: FakeIdbRequestLike<T> }) => void) | null;
  onerror: ((event: { readonly target: FakeIdbRequestLike<T> }) => void) | null;
  onupgradeneeded?:
    | ((event: {
        readonly target: FakeIdbRequestLike<T>;
        readonly oldVersion: number;
        readonly newVersion: number | null;
      }) => void)
    | null;
  addEventListener: (
    type: string,
    listener: (event: { readonly target: FakeIdbRequestLike<T> }) => void,
  ) => void;
  removeEventListener: (
    type: string,
    listener: (event: { readonly target: FakeIdbRequestLike<T> }) => void,
  ) => void;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toIdbKeyString(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'bigint') {
    return String(value);
  }
  throw new DOMException('Unsupported IndexedDB key type', 'DataError');
}

function cloneAndValidateNoSab(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    if (value.buffer instanceof SharedArrayBuffer) {
      throw new DOMException(
        'Cannot structured-clone a Uint8Array backed by SharedArrayBuffer',
        'DataCloneError',
      );
    }
    const copy = new Uint8Array(value.byteLength);
    copy.set(value);
    return copy;
  }
  if (value instanceof ArrayBuffer) {
    return value.slice(0);
  }
  if (value instanceof SharedArrayBuffer) {
    throw new DOMException(
      'Cannot structured-clone a SharedArrayBuffer',
      'DataCloneError',
    );
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneAndValidateNoSab(item));
  }
  if (isPlainRecord(value)) {
    const cloned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      cloned[k] = cloneAndValidateNoSab(v);
    }
    return cloned;
  }
  return value;
}

function collectUint8Arrays(value: unknown, out: Uint8Array[]): void {
  if (value instanceof Uint8Array) {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectUint8Arrays(item, out);
    }
    return;
  }
  if (isPlainRecord(value)) {
    for (const v of Object.values(value)) {
      collectUint8Arrays(v, out);
    }
  }
}

interface FakeIdbHarness {
  readonly indexedDB: IDBFactory;
  readonly databases: Map<string, FakeIdbDatabaseState>;
  readonly getOpenCount: () => number;
  readonly getCloseCount: () => number;
  readonly getChunkPutCount: () => number;
  readonly getStoredChunks: (dbName?: string) => Map<string, unknown>;
  readonly getStoredMeta: (dbName?: string) => Map<string, unknown>;
}

function createFakeIdbHarness(options?: FakeIdbOptions): FakeIdbHarness {
  const databases = new Map<string, FakeIdbDatabaseState>();
  let openCount = 0;
  let closeCount = 0;
  let chunkPutCount = 0;

  function makeRequest<T>(): {
    readonly req: FakeIdbRequestLike<T>;
    readonly fire: (
      type: 'success' | 'error' | 'upgradeneeded',
      extra?: { readonly oldVersion: number; readonly newVersion: number | null },
    ) => void;
  } {
    const listeners = new Map<
      string,
      Set<(event: { readonly target: FakeIdbRequestLike<T> }) => void>
    >();
    const req: FakeIdbRequestLike<T> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
      addEventListener(type, listener) {
        let bucket = listeners.get(type);
        if (bucket === undefined) {
          bucket = new Set();
          listeners.set(type, bucket);
        }
        bucket.add(listener);
      },
      removeEventListener(type, listener) {
        listeners.get(type)?.delete(listener);
      },
    };

    const fire = (
      type: 'success' | 'error' | 'upgradeneeded',
      extra?: { readonly oldVersion: number; readonly newVersion: number | null },
    ): void => {
      const event = {
        target: req,
        oldVersion: extra?.oldVersion ?? 0,
        newVersion: extra?.newVersion ?? null,
      };
      if (type === 'success') {
        req.onsuccess?.(event);
      } else if (type === 'error') {
        req.onerror?.(event);
      } else {
        req.onupgradeneeded?.(event);
      }
      const bucket = listeners.get(type);
      if (bucket !== undefined) {
        for (const listener of [...bucket]) {
          listener(event);
        }
      }
    };

    return { req, fire };
  }

  function createDbHandle(dbName: string, state: FakeIdbDatabaseState): unknown {
    const objectStoreNames = {
      get length(): number {
        return state.stores.size;
      },
      contains(name: string): boolean {
        return state.stores.has(name);
      },
      item(index: number): string | null {
        const keys = [...state.stores.keys()];
        return keys[index] ?? null;
      },
      [Symbol.iterator](): IterableIterator<string> {
        return state.stores.keys();
      },
    };

    return {
      name: dbName,
      get version(): number {
        return state.version;
      },
      objectStoreNames,
      createObjectStore(
        storeName: string,
        storeOptions?: { readonly keyPath?: string | string[] | null },
      ) {
        const keyPath =
          typeof storeOptions?.keyPath === 'string' ? storeOptions.keyPath : null;
        if (!state.stores.has(storeName)) {
          state.stores.set(storeName, {
            keyPath,
            records: new Map<string, unknown>(),
          });
        }
        return { name: storeName, keyPath };
      },
      close(): void {
        closeCount += 1;
      },
      transaction(storeNames: string | readonly string[]) {
        const allowed = new Set(
          typeof storeNames === 'string' ? [storeNames] : [...storeNames],
        );
        const txListeners = new Map<string, Set<(event: unknown) => void>>();
        let pendingOps = 0;
        let finished = false;
        let failed = false;
        let txError: DOMException | null = null;

        const tx = {
          get error(): DOMException | null {
            return txError;
          },
          oncomplete: null as ((event: unknown) => void) | null,
          onerror: null as ((event: unknown) => void) | null,
          onabort: null as ((event: unknown) => void) | null,
          addEventListener(type: string, listener: (event: unknown) => void) {
            let bucket = txListeners.get(type);
            if (bucket === undefined) {
              bucket = new Set();
              txListeners.set(type, bucket);
            }
            bucket.add(listener);
          },
          removeEventListener(type: string, listener: (event: unknown) => void) {
            txListeners.get(type)?.delete(listener);
          },
          abort(): void {
            if (finished) {
              return;
            }
            finished = true;
            failed = true;
            const event = { target: tx };
            tx.onabort?.(event);
            const bucket = txListeners.get('abort');
            if (bucket !== undefined) {
              for (const listener of [...bucket]) {
                listener(event);
              }
            }
          },
          objectStore(storeName: string) {
            if (!allowed.has(storeName)) {
              throw new DOMException(
                `Store ${storeName} not in transaction scope`,
                'NotFoundError',
              );
            }
            const store = state.stores.get(storeName);
            if (store === undefined) {
              throw new DOMException(
                `Object store ${storeName} not found`,
                'NotFoundError',
              );
            }

            const scheduleFinishCheck = (): void => {
              queueMicrotask(() => {
                if (finished || pendingOps > 0) {
                  return;
                }
                finished = true;
                const event = { target: tx };
                if (failed) {
                  tx.onerror?.(event);
                  const errBucket = txListeners.get('error');
                  if (errBucket !== undefined) {
                    for (const listener of [...errBucket]) {
                      listener(event);
                    }
                  }
                  tx.onabort?.(event);
                  const abortBucket = txListeners.get('abort');
                  if (abortBucket !== undefined) {
                    for (const listener of [...abortBucket]) {
                      listener(event);
                    }
                  }
                } else {
                  tx.oncomplete?.(event);
                  const doneBucket = txListeners.get('complete');
                  if (doneBucket !== undefined) {
                    for (const listener of [...doneBucket]) {
                      listener(event);
                    }
                  }
                }
              });
            };

            const resolveRecordKey = (value: unknown, explicitKey?: unknown): string => {
              if (explicitKey !== undefined) {
                return toIdbKeyString(explicitKey);
              }
              if (store.keyPath !== null && isPlainRecord(value)) {
                const extracted = value[store.keyPath];
                if (extracted !== undefined) {
                  return toIdbKeyString(extracted);
                }
              }
              throw new DOMException('Missing key for object store put', 'DataError');
            };

            return {
              put(value: unknown, key?: unknown) {
                const { req, fire } = makeRequest<string>();
                pendingOps += 1;
                const currentChunkIndex =
                  storeName === TABLE_CACHE_CHUNKS_STORE ? chunkPutCount : -1;
                if (storeName === TABLE_CACHE_CHUNKS_STORE) {
                  chunkPutCount += 1;
                }

                queueMicrotask(() => {
                  try {
                    if (
                      storeName === TABLE_CACHE_CHUNKS_STORE &&
                      options?.failChunkPutAtIndex !== undefined &&
                      currentChunkIndex === options.failChunkPutAtIndex
                    ) {
                      throw (
                        options.chunkPutError ??
                        new DOMException(
                          'IndexedDB storage quota exceeded',
                          'QuotaExceededError',
                        )
                      );
                    }
                    const cloned = cloneAndValidateNoSab(value);
                    const recordKey = resolveRecordKey(cloned, key);
                    store.records.set(recordKey, cloned);
                    req.result = recordKey;
                    fire('success');
                  } catch (err: unknown) {
                    const domErr =
                      err instanceof DOMException
                        ? err
                        : new DOMException(
                            err instanceof Error ? err.message : 'Unknown IndexedDB error',
                            'UnknownError',
                          );
                    req.error = domErr;
                    txError = domErr;
                    failed = true;
                    fire('error');
                  } finally {
                    pendingOps -= 1;
                    scheduleFinishCheck();
                  }
                });
                return req;
              },
              get(key: unknown) {
                const { req, fire } = makeRequest<unknown>();
                pendingOps += 1;
                queueMicrotask(() => {
                  const found = store.records.get(toIdbKeyString(key));
                  req.result =
                    found === undefined ? undefined : cloneAndValidateNoSab(found);
                  fire('success');
                  pendingOps -= 1;
                  scheduleFinishCheck();
                });
                return req;
              },
              delete(key: unknown) {
                const { req, fire } = makeRequest<undefined>();
                pendingOps += 1;
                queueMicrotask(() => {
                  store.records.delete(toIdbKeyString(key));
                  req.result = undefined;
                  fire('success');
                  pendingOps -= 1;
                  scheduleFinishCheck();
                });
                return req;
              },
              getAllKeys() {
                const { req, fire } = makeRequest<string[]>();
                pendingOps += 1;
                queueMicrotask(() => {
                  req.result = [...store.records.keys()];
                  fire('success');
                  pendingOps -= 1;
                  scheduleFinishCheck();
                });
                return req;
              },
            };
          },
        };

        return tx;
      },
    };
  }

  const fakeFactory = {
    open(name: string, version?: number) {
      openCount += 1;
      const { req, fire } = makeRequest<unknown>();
      queueMicrotask(() => {
        if (options?.failOpenWith !== undefined) {
          req.error = options.failOpenWith;
          fire('error');
          return;
        }
        let state = databases.get(name);
        const targetVersion = version ?? (state?.version ?? 1);
        const oldVersion = state?.version ?? 0;
        if (state === undefined) {
          state = {
            version: targetVersion,
            stores: new Map<string, FakeIdbStoreState>(),
          };
          databases.set(name, state);
        }
        const handle = createDbHandle(name, state);
        req.result = handle;
        if (targetVersion > oldVersion) {
          state.version = targetVersion;
          fire('upgradeneeded', { oldVersion, newVersion: targetVersion });
        }
        fire('success');
      });
      return req;
    },
  };

  return {
    indexedDB: fakeFactory as unknown as IDBFactory,
    databases,
    getOpenCount: () => openCount,
    getCloseCount: () => closeCount,
    getChunkPutCount: () => chunkPutCount,
    getStoredChunks(dbName = TABLE_CACHE_DB_NAME): Map<string, unknown> {
      return (
        databases.get(dbName)?.stores.get(TABLE_CACHE_CHUNKS_STORE)?.records ??
        new Map<string, unknown>()
      );
    },
    getStoredMeta(dbName = TABLE_CACHE_DB_NAME): Map<string, unknown> {
      return (
        databases.get(dbName)?.stores.get(TABLE_CACHE_META_STORE)?.records ??
        new Map<string, unknown>()
      );
    },
  };
}

// ---------------------------------------------------------------------------
// Mock Workers & Mock Cube48OptModule helpers for T05, T06, T07
// ---------------------------------------------------------------------------

interface MockOptimalWorkerScope extends OptimalWorkerScope {
  readonly posted: OptimalWorkerResponse[];
  readonly listenerCount: () => number;
  readonly dispatch: (request: OptimalWorkerRequest) => void;
}

function createMockOptimalWorkerScope(): MockOptimalWorkerScope {
  const listeners = new Set<(event: { readonly data: OptimalWorkerRequest }) => void>();
  const posted: OptimalWorkerResponse[] = [];

  return {
    posted,
    addEventListener(type: string, listener) {
      if (type === 'message') {
        listeners.add(listener);
      }
    },
    removeEventListener(type: string, listener) {
      if (type === 'message') {
        listeners.delete(listener);
      }
    },
    postMessage(message) {
      posted.push(message);
    },
    listenerCount() {
      return listeners.size;
    },
    dispatch(request) {
      for (const listener of [...listeners]) {
        listener({ data: request });
      }
    },
  };
}

class MockOptimalWorker implements OptimalWorkerLike {
  readonly sent: OptimalWorkerRequest[] = [];
  private readonly messageListeners = new Set<
    (event: { readonly data: OptimalWorkerResponse }) => void
  >();
  private readonly errorListeners = new Set<
    (event: { readonly message?: string; readonly error?: unknown }) => void
  >();
  private terminateCalls = 0;
  private readonly onPostMessage?: (
    request: OptimalWorkerRequest,
    worker: MockOptimalWorker,
  ) => void;

  constructor(
    onPostMessage?: (request: OptimalWorkerRequest, worker: MockOptimalWorker) => void,
  ) {
    if (onPostMessage !== undefined) {
      this.onPostMessage = onPostMessage;
    }
  }

  postMessage(message: OptimalWorkerRequest): void {
    this.sent.push(message);
    this.onPostMessage?.(message, this);
  }

  addEventListener(
    type: 'message',
    listener: (event: { readonly data: OptimalWorkerResponse }) => void,
  ): void;
  addEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  addEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { readonly data: OptimalWorkerResponse }) => void)
      | ((event: { readonly message?: string; readonly error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.add(
        listener as (event: { readonly data: OptimalWorkerResponse }) => void,
      );
    } else {
      this.errorListeners.add(
        listener as (event: { readonly message?: string; readonly error?: unknown }) => void,
      );
    }
  }

  removeEventListener(
    type: 'message',
    listener: (event: { readonly data: OptimalWorkerResponse }) => void,
  ): void;
  removeEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  removeEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { readonly data: OptimalWorkerResponse }) => void)
      | ((event: { readonly message?: string; readonly error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.delete(
        listener as (event: { readonly data: OptimalWorkerResponse }) => void,
      );
    } else {
      this.errorListeners.delete(
        listener as (event: { readonly message?: string; readonly error?: unknown }) => void,
      );
    }
  }

  terminate(): void {
    this.terminateCalls += 1;
  }

  getTerminateCalls(): number {
    return this.terminateCalls;
  }

  getMessageListenerCount(): number {
    return this.messageListeners.size;
  }

  getErrorListenerCount(): number {
    return this.errorListeners.size;
  }

  emitMessage(response: OptimalWorkerResponse): void {
    for (const listener of [...this.messageListeners]) {
      listener({ data: response });
    }
  }

  emitError(event: { readonly message?: string; readonly error?: unknown }): void {
    for (const listener of [...this.errorListeners]) {
      listener(event);
    }
  }
}

class MockFastWorker implements WorkerLike {
  readonly sent: KociembaWorkerRequest[] = [];
  private readonly messageListeners = new Set<
    (event: { readonly data: KociembaWorkerResponse }) => void
  >();
  private readonly errorListeners = new Set<
    (event: { readonly message?: string; readonly error?: unknown }) => void
  >();
  private terminateCalls = 0;
  private readonly onPostMessage?: (
    request: KociembaWorkerRequest,
    worker: MockFastWorker,
  ) => void;

  constructor(
    onPostMessage?: (request: KociembaWorkerRequest, worker: MockFastWorker) => void,
  ) {
    if (onPostMessage !== undefined) {
      this.onPostMessage = onPostMessage;
    }
  }

  postMessage(message: KociembaWorkerRequest): void {
    this.sent.push(message);
    this.onPostMessage?.(message, this);
  }

  addEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerResponse }) => void,
  ): void;
  addEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  addEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { readonly data: KociembaWorkerResponse }) => void)
      | ((event: { readonly message?: string; readonly error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.add(
        listener as (event: { readonly data: KociembaWorkerResponse }) => void,
      );
    } else {
      this.errorListeners.add(
        listener as (event: { readonly message?: string; readonly error?: unknown }) => void,
      );
    }
  }

  removeEventListener(
    type: 'message',
    listener: (event: { readonly data: KociembaWorkerResponse }) => void,
  ): void;
  removeEventListener(
    type: 'error',
    listener: (event: { readonly message?: string; readonly error?: unknown }) => void,
  ): void;
  removeEventListener(
    type: 'message' | 'error',
    listener:
      | ((event: { readonly data: KociembaWorkerResponse }) => void)
      | ((event: { readonly message?: string; readonly error?: unknown }) => void),
  ): void {
    if (type === 'message') {
      this.messageListeners.delete(
        listener as (event: { readonly data: KociembaWorkerResponse }) => void,
      );
    } else {
      this.errorListeners.delete(
        listener as (event: { readonly message?: string; readonly error?: unknown }) => void,
      );
    }
  }

  terminate(): void {
    this.terminateCalls += 1;
  }

  getTerminateCalls(): number {
    return this.terminateCalls;
  }

  emitMessage(response: KociembaWorkerResponse): void {
    for (const listener of [...this.messageListeners]) {
      listener({ data: response });
    }
  }
}

interface MockWasmConfig {
  readonly tableName?: string;
  readonly tableSize?: number;
  readonly memPtr?: number;
  readonly checksumMismatchOnLoadFromMem?: boolean;
  readonly tamperSolution?: string;
  readonly onSolveScramble?: (
    scramble: string,
    nThreads: number,
    maxSolutions: number,
    verbose: number,
  ) => void;
}

interface MockInitCall {
  readonly mode: number;
  readonly nThreads: number;
  readonly extMemAllocatedBeforeInit: boolean;
}

interface MockWasmTracker {
  readonly factory: Cube48OptModuleFactory;
  readonly initCalls: MockInitCall[];
  readonly solveCalls: {
    readonly scramble: string;
    readonly nThreads: number;
    readonly maxSolutions: number;
    readonly verbose: number;
  }[];
  readonly expectedTableBytes: Uint8Array;
  readonly getObservedRestoredBytes: () => Uint8Array | null;
  readonly getInstanceCount: () => number;
}

function isAllZeroBytes(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.byteLength; i += 1) {
    if (bytes[i] !== 0) {
      return false;
    }
  }
  return true;
}

function createMockWasmFactory(config?: MockWasmConfig): MockWasmTracker {
  const tableName = config?.tableName ?? 'h48prun01.dat';
  const tableSize = config?.tableSize ?? 64;
  const memPtr = config?.memPtr ?? 32;
  const expectedTableBytes = new Uint8Array(tableSize);
  for (let i = 0; i < tableSize; i += 1) {
    expectedTableBytes[i] = ((i * 29 + 17) % 255) + 1;
  }

  const initCalls: MockInitCall[] = [];
  const solveCalls: {
    readonly scramble: string;
    readonly nThreads: number;
    readonly maxSolutions: number;
    readonly verbose: number;
  }[] = [];
  let observedRestoredBytes: Uint8Array | null = null;
  let instanceCount = 0;

  const factory: Cube48OptModuleFactory = (
    moduleOptions?: Cube48OptModuleOptions,
  ): Promise<Cube48OptModule> => {
    instanceCount += 1;
    const sab = new SharedArrayBuffer(memPtr + tableSize + 64);
    const heap = new Uint8Array(sab);
    const print = moduleOptions?.print;
    let extMemAllocated = false;

    const mod: Cube48OptModule = {
      get HEAPU8(): Uint8Array {
        return heap;
      },
      _get_mem_ptr(): number {
        extMemAllocated = true;
        return memPtr;
      },
      get_table_name(): string {
        return tableName;
      },
      get_table_size(): bigint {
        return BigInt(tableSize);
      },
      init(mode: number, nThreads: number): number {
        const extMemAllocatedBeforeInit = extMemAllocated;
        initCalls.push({ mode, nThreads, extMemAllocatedBeforeInit });
        if (mode === -1) {
          return 0;
        }
        if ((mode !== 0 && mode !== 1) || nThreads < 1) {
          return -1;
        }
        if (extMemAllocatedBeforeInit) {
          const snapshot = new Uint8Array(tableSize);
          snapshot.set(heap.subarray(memPtr, memPtr + tableSize));
          observedRestoredBytes = snapshot;
          if (isAllZeroBytes(snapshot)) {
            print?.('Avg: 0.000, 0 entry, checksum=0x00000028 ok');
            return 0;
          }
          if (config?.checksumMismatchOnLoadFromMem === true) {
            print?.('Avg: 9.605, 117567450 entry, checksum=0xdeadbeef mismatch');
            return 0;
          }
          print?.('Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok');
          return 0;
        }
        heap.set(expectedTableBytes, memPtr);
        print?.('Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok');
        return 0;
      },
      solve_scramble(
        scramble: string,
        nThreads: number,
        maxSolutions: number,
        verbose: number,
      ): string {
        solveCalls.push({ scramble, nThreads, maxSolutions, verbose });
        config?.onSolveScramble?.(scramble, nThreads, maxSolutions, verbose);

        // Echoed bare scramble (real verbose=2 behavior — MUST be ignored by parser)
        print?.(`${scramble} `);
        print?.(
          '\rsearching depth 0...\rsearching depth 10...13/19 node(s), tt=12.483 ms, ...',
        );
        print?.(
          '\rsearching depth 14...heuris=43254/0...436652/28 node(s), tt=46.643 ms, ...',
        );

        const solutionStr =
          config?.tamperSolution !== undefined
            ? config.tamperSolution
            : formatMoves(invertMoves(parseMoves(scramble)));
        const solutionMoves =
          solutionStr.trim().length === 0 ? [] : parseMoves(solutionStr);

        print?.(`Solution found!: ${solutionStr} `);
        print?.(
          `Cube1 finished in ${String(solutionMoves.length)}, 512381/227 node(s), tt=48.133 ms, ...`,
        );
        return solutionStr;
      },
    };

    return Promise.resolve(mod);
  };

  return {
    factory,
    initCalls,
    solveCalls,
    expectedTableBytes,
    getObservedRestoredBytes: () => observedRestoredBytes,
    getInstanceCount: () => instanceCount,
  };
}

// ===========================================================================
// T01: checkOptimalCapabilities
// ===========================================================================

describe('T01: checkOptimalCapabilities', () => {
  it('returns CROSS_ORIGIN_ISOLATION_REQUIRED in default Node env and when COOP/COEP or SAB is missing', () => {
    const defaultNodeCaps = checkOptimalCapabilities();
    expect(defaultNodeCaps.supported).toBe(false);
    expect(defaultNodeCaps.reason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    expect(defaultNodeCaps.crossOriginIsolated).toBe(false);

    const noCoop = checkOptimalCapabilities({
      webAssemblyAvailable: true,
      crossOriginIsolated: false,
      sharedArrayBufferAvailable: true,
      workerAvailable: true,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    });
    expect(noCoop.supported).toBe(false);
    expect(noCoop.reason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    expect(noCoop.crossOriginIsolated).toBe(false);
    expect(noCoop.sharedArrayBufferAvailable).toBe(true);

    const noSab = checkOptimalCapabilities({
      webAssemblyAvailable: true,
      crossOriginIsolated: true,
      sharedArrayBufferAvailable: false,
      workerAvailable: true,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    });
    expect(noSab.supported).toBe(false);
    expect(noSab.reason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    expect(noSab.crossOriginIsolated).toBe(true);
    expect(noSab.sharedArrayBufferAvailable).toBe(false);

    // COOP/COEP check must take precedence over workerAvailable
    const noCoopAndNoWorker = checkOptimalCapabilities({
      webAssemblyAvailable: true,
      crossOriginIsolated: false,
      sharedArrayBufferAvailable: false,
      workerAvailable: false,
    });
    expect(noCoopAndNoWorker.supported).toBe(false);
    expect(noCoopAndNoWorker.reason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
  });

  it('returns WEBASSEMBLY_UNAVAILABLE and WORKER_UNAVAILABLE in strict priority order', () => {
    const noWasm = checkOptimalCapabilities({
      webAssemblyAvailable: false,
      crossOriginIsolated: true,
      sharedArrayBufferAvailable: true,
      workerAvailable: true,
    });
    expect(noWasm.supported).toBe(false);
    expect(noWasm.reason).toBe('WEBASSEMBLY_UNAVAILABLE');

    const noWasmOrCoop = checkOptimalCapabilities({
      webAssemblyAvailable: false,
      crossOriginIsolated: false,
      sharedArrayBufferAvailable: false,
      workerAvailable: false,
    });
    expect(noWasmOrCoop.supported).toBe(false);
    expect(noWasmOrCoop.reason).toBe('WEBASSEMBLY_UNAVAILABLE');

    const noWorker = checkOptimalCapabilities({
      webAssemblyAvailable: true,
      crossOriginIsolated: true,
      sharedArrayBufferAvailable: true,
      workerAvailable: false,
    });
    expect(noWorker.supported).toBe(false);
    expect(noWorker.reason).toBe('WORKER_UNAVAILABLE');
  });

  it('returns supported: true with full metadata when all browser requirements hold', () => {
    const desktopCaps = checkOptimalCapabilities({
      webAssemblyAvailable: true,
      crossOriginIsolated: true,
      sharedArrayBufferAvailable: true,
      workerAvailable: true,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
      isMobile: false,
    });
    expect(desktopCaps).toEqual({
      supported: true,
      crossOriginIsolated: true,
      sharedArrayBufferAvailable: true,
      defaultTier: 'cube48opt3',
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
    });
    expect(desktopCaps.reason).toBeUndefined();

    const overriddenCaps = checkOptimalCapabilities({
      webAssemblyAvailable: true,
      crossOriginIsolated: true,
      sharedArrayBufferAvailable: true,
      workerAvailable: true,
      hardwareConcurrency: 4,
      tierOverride: 'opt1',
    });
    expect(overriddenCaps.supported).toBe(true);
    expect(overriddenCaps.defaultTier).toBe('cube48opt1');
    expect(overriddenCaps.hardwareConcurrency).toBe(4);
    expect(overriddenCaps.deviceMemoryGb).toBeUndefined();
  });
});

// ===========================================================================
// T02: selectDefaultWasmTier, selectOptimalThreadCount & OptimalSolverError
// ===========================================================================

describe('T02: selectDefaultWasmTier, selectOptimalThreadCount & protocol constants', () => {
  it('exports protocol constants and OptimalSolverError metadata', () => {
    expect(OPTIMAL_WASM_TIERS).toEqual(['cube48opt1', 'cube48opt3']);
    expect(OPTIMAL_DEFAULT_DESKTOP_MEMORY_GB).toBe(8);
    expect(OPTIMAL_MIN_THREADS).toBe(1);
    expect(OPTIMAL_MAX_THREADS).toBe(16);
    expect(OPTIMAL_MOBILE_MAX_THREADS).toBe(4);
    expect(typeof readDefaultIsMobile).toBe('function');

    const cause = new Error('underlying');
    const err = new OptimalSolverError('OPTIMAL_UNSUPPORTED', 'Requires COOP/COEP', {
      unsupportedReason: 'CROSS_ORIGIN_ISOLATION_REQUIRED',
      cause,
    });
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(OptimalSolverError);
    expect(err.name).toBe('OptimalSolverError');
    expect(err.code).toBe('OPTIMAL_UNSUPPORTED');
    expect(err.unsupportedReason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    expect(err.validationCode).toBeUndefined();
    expect(err.cause).toBe(cause);
  });

  it('selects cube48opt3 on >= 8 GB desktop, cube48opt1 on <= 4 GB or mobile, and respects explicit overrides', () => {
    // Desktop RAM tiers
    expect(selectDefaultWasmTier({ deviceMemoryGb: 8, isMobile: false })).toBe('cube48opt3');
    expect(selectDefaultWasmTier({ deviceMemoryGb: 16, isMobile: false })).toBe('cube48opt3');
    expect(selectDefaultWasmTier({ deviceMemoryGb: 4, isMobile: false })).toBe('cube48opt1');
    expect(selectDefaultWasmTier({ deviceMemoryGb: 2, isMobile: false })).toBe('cube48opt1');
    expect(selectDefaultWasmTier({ deviceMemoryGb: 7.5, isMobile: false })).toBe('cube48opt1');

    // Mobile always defaults to cube48opt1 unless explicitly overridden
    expect(selectDefaultWasmTier({ deviceMemoryGb: 8, isMobile: true })).toBe('cube48opt1');
    expect(
      selectDefaultWasmTier({ deviceMemoryGb: 16, hardwareConcurrency: 12, isMobile: true }),
    ).toBe('cube48opt1');

    // Explicit overrides always win
    expect(
      selectDefaultWasmTier({ override: 'cube48opt1', deviceMemoryGb: 16, isMobile: false }),
    ).toBe('cube48opt1');
    expect(
      selectDefaultWasmTier({ override: 'opt1', deviceMemoryGb: 16, isMobile: false }),
    ).toBe('cube48opt1');
    expect(
      selectDefaultWasmTier({ override: 'cube48opt3', deviceMemoryGb: 2, isMobile: true }),
    ).toBe('cube48opt3');
    expect(
      selectDefaultWasmTier({ override: 'opt3', deviceMemoryGb: 2, isMobile: true }),
    ).toBe('cube48opt3');

    // Undefined deviceMemoryGb falls back to hardwareConcurrency threshold (>= 8 -> opt3, < 8 -> opt1)
    expect(selectDefaultWasmTier({ hardwareConcurrency: 8, isMobile: false })).toBe('cube48opt3');
    expect(selectDefaultWasmTier({ hardwareConcurrency: 12, isMobile: false })).toBe('cube48opt3');
    expect(selectDefaultWasmTier({ hardwareConcurrency: 7, isMobile: false })).toBe('cube48opt1');
    expect(selectDefaultWasmTier({ hardwareConcurrency: 4, isMobile: false })).toBe('cube48opt1');
  });

  it('clamps selectOptimalThreadCount cleanly to [1, 16]', () => {
    expect(selectOptimalThreadCount(1)).toBe(1);
    expect(selectOptimalThreadCount(4)).toBe(4);
    expect(selectOptimalThreadCount(8)).toBe(8);
    expect(selectOptimalThreadCount(12)).toBe(12);
    expect(selectOptimalThreadCount(16)).toBe(16);
    expect(selectOptimalThreadCount(128)).toBe(16);
    expect(selectOptimalThreadCount(0)).toBe(1);
    expect(selectOptimalThreadCount(-4)).toBe(1);

    for (const edge of [
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      const threads = selectOptimalThreadCount(edge);
      expect(Number.isInteger(threads)).toBe(true);
      expect(threads).toBeGreaterThanOrEqual(OPTIMAL_MIN_THREADS);
      expect(threads).toBeLessThanOrEqual(OPTIMAL_MAX_THREADS);
    }
  });

  it('computes safe default thread counts across desktop and mobile hardwareConcurrency values', () => {
    const cases: readonly {
      readonly hc: number | undefined;
      readonly desktop: number;
      readonly mobile: number;
    }[] = [
      { hc: undefined, desktop: 3, mobile: 2 },
      { hc: Number.NaN, desktop: 3, mobile: 2 },
      { hc: Number.POSITIVE_INFINITY, desktop: 3, mobile: 2 },
      { hc: -2, desktop: 1, mobile: 1 },
      { hc: 0, desktop: 1, mobile: 1 },
      { hc: 1, desktop: 1, mobile: 1 },
      { hc: 2, desktop: 1, mobile: 1 },
      { hc: 4, desktop: 3, mobile: 2 },
      { hc: 8, desktop: 7, mobile: 4 },
      { hc: 10, desktop: 8, mobile: 4 },
      { hc: 12, desktop: 10, mobile: 4 },
      { hc: 16, desktop: 14, mobile: 4 },
      { hc: 20, desktop: 16, mobile: 4 },
      { hc: 32, desktop: 16, mobile: 4 },
    ];

    for (const row of cases) {
      expect(
        selectDefaultOptimalThreadCount(row.hc, false),
        `desktop hc=${String(row.hc)}`,
      ).toBe(row.desktop);
      expect(
        selectDefaultOptimalThreadCount(row.hc, true),
        `mobile hc=${String(row.hc)}`,
      ).toBe(row.mobile);
    }
  });
});

// ===========================================================================
// T03: parseCube48OptOutputLine
// ===========================================================================

describe('T03: parseCube48OptOutputLine', () => {
  it('parses multi-\\r searching depth lines with nodesExplored and ms/s elapsedMs', () => {
    const multiSegment =
      '\rsearching depth 0...\rsearching depth 10...13/19 node(s), tt=12.483 ms, ...';
    const parsedMulti = parseCube48OptOutputLine(multiSegment);
    expect(parsedMulti.kind).toBe('searching');
    if (parsedMulti.kind !== 'searching') {
      throw new Error('Expected searching line');
    }
    expect(parsedMulti.depth).toBe(10);
    expect(parsedMulti.nodesExplored).toBe(13);
    expect(parsedMulti.elapsedMs).toBeCloseTo(12.483, 3);
    expect(parsedMulti.raw).toBe(multiSegment);

    const heuristicLine =
      '\rsearching depth 14...heuris=43254/0...436652/28 node(s), tt=46.643 ms, ...';
    const parsedHeuris = parseCube48OptOutputLine(heuristicLine);
    expect(parsedHeuris.kind).toBe('searching');
    if (parsedHeuris.kind !== 'searching') {
      throw new Error('Expected searching line');
    }
    expect(parsedHeuris.depth).toBe(14);
    expect(parsedHeuris.nodesExplored).toBe(436652);
    expect(parsedHeuris.elapsedMs).toBeCloseTo(46.643, 3);

    const secondsLine = '\rsearching depth 17...900123/42 node(s), tt=1.25 s, ...';
    const parsedSec = parseCube48OptOutputLine(secondsLine);
    expect(parsedSec.kind).toBe('searching');
    if (parsedSec.kind !== 'searching') {
      throw new Error('Expected searching line');
    }
    expect(parsedSec.depth).toBe(17);
    expect(parsedSec.nodesExplored).toBe(900123);
    expect(parsedSec.elapsedMs).toBeCloseTo(1250, 3);

    const minimalSearch = '\rsearching depth 0...';
    const parsedMin = parseCube48OptOutputLine(minimalSearch);
    expect(parsedMin.kind).toBe('searching');
    if (parsedMin.kind !== 'searching') {
      throw new Error('Expected searching line');
    }
    expect(parsedMin.depth).toBe(0);
    expect(parsedMin.nodesExplored).toBeUndefined();
    expect(parsedMin.elapsedMs).toBeUndefined();
  });

  it('parses Solution found!:, finished, unsolved, and table-status lines', () => {
    const solLine = "Solution found!: F2 U' B' L  D' F' R  U2 B  L' D2 F  U' R' ";
    const parsedSol = parseCube48OptOutputLine(solLine);
    expect(parsedSol.kind).toBe('solution');
    if (parsedSol.kind !== 'solution') {
      throw new Error('Expected solution line');
    }
    expect(parsedSol.moves).toEqual([
      'F2',
      "U'",
      "B'",
      'L',
      "D'",
      "F'",
      'R',
      'U2',
      'B',
      "L'",
      'D2',
      'F',
      "U'",
      "R'",
    ]);

    const emptySol = parseCube48OptOutputLine('Solution found!:   ');
    expect(emptySol).toEqual({
      kind: 'solution',
      moves: [],
      raw: 'Solution found!:   ',
    });

    const finishedLine = 'Cube1 finished in 14, 512381/227 node(s), tt=48.133 ms, ...';
    const parsedFin = parseCube48OptOutputLine(finishedLine);
    expect(parsedFin.kind).toBe('finished');
    if (parsedFin.kind !== 'finished') {
      throw new Error('Expected finished line');
    }
    expect(parsedFin.depth).toBe(14);
    expect(parsedFin.nodesExplored).toBe(512381);
    expect(parsedFin.elapsedMs).toBeCloseTo(48.133, 3);

    const finishedSec = parseCube48OptOutputLine(
      'Cube1 finished in 18, 987654/100 node(s), tt=2.5 s',
    );
    expect(finishedSec.kind).toBe('finished');
    if (finishedSec.kind === 'finished') {
      expect(finishedSec.depth).toBe(18);
      expect(finishedSec.nodesExplored).toBe(987654);
      expect(finishedSec.elapsedMs).toBeCloseTo(2500, 3);
    }

    const unsolvedLine = 'Cube1 unsolved in 20';
    expect(parseCube48OptOutputLine(unsolvedLine)).toEqual({
      kind: 'unsolved',
      depth: 20,
      raw: unsolvedLine,
    });

    const checksumOk = parseCube48OptOutputLine(
      'Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok',
    );
    expect(checksumOk.kind).toBe('table-status');
    if (checksumOk.kind !== 'table-status') {
      throw new Error('Expected table-status line');
    }
    expect(checksumOk.checksum).toBe('0x780e1cba');
    expect(checksumOk.checksumOk).toBe(true);

    const checksumMismatch = parseCube48OptOutputLine(
      'Avg: 9.605, 117567450 entry, checksum=0xdeadbeef mismatch',
    );
    expect(checksumMismatch.kind).toBe('table-status');
    if (checksumMismatch.kind !== 'table-status') {
      throw new Error('Expected table-status line');
    }
    expect(checksumMismatch.checksum).toBe('0xdeadbeef');
    expect(checksumMismatch.checksumOk).toBe(false);

    const depthSize = parseCube48OptOutputLine('depth=5, size=123456');
    expect(depthSize.kind).toBe('table-status');
    if (depthSize.kind !== 'table-status') {
      throw new Error('Expected table-status line');
    }
    expect(depthSize.depth).toBe(5);
    expect(depthSize.entryCount).toBe(123456);
  });

  it('parses cube48opt3 hash-table cold-start progress lines before depth= regex', () => {
    const useHashTable = parseCube48OptOutputLine('use hash table');
    expect(useHashTable).toEqual({
      kind: 'table-progress',
      hashTableInit: true,
      raw: 'use hash table',
    });

    const smallInitEnd = parseCube48OptOutputLine('small table init end, depth=6, size=0');
    expect(smallInitEnd).toEqual({
      kind: 'table-progress',
      hashTableInit: true,
      raw: 'small table init end, depth=6, size=0',
    });

    const handledStart = parseCube48OptOutputLine('handled 1%, node_cnt=94500839');
    expect(handledStart).toEqual({
      kind: 'table-progress',
      hashTableInit: true,
      percent: 1,
      nodesExplored: 94500839,
      raw: 'handled 1%, node_cnt=94500839',
    });

    const handledMid = parseCube48OptOutputLine('handled 42%, node_cnt=1145697972');
    expect(handledMid).toEqual({
      kind: 'table-progress',
      hashTableInit: true,
      percent: 42,
      nodesExplored: 1145697972,
      raw: 'handled 42%, node_cnt=1145697972',
    });

    const handledNearEnd = parseCube48OptOutputLine('handled 94%, node_cnt=2357443568');
    expect(handledNearEnd).toEqual({
      kind: 'table-progress',
      hashTableInit: true,
      percent: 94,
      nodesExplored: 2357443568,
      raw: 'handled 94%, node_cnt=2357443568',
    });
  });

  it('strictly ignores bare echoed scramble lines and miscellaneous noise', () => {
    const echoedScramble = "R  U  F' D2 L  B' U2 R' F  D  L' B  U  F2 ";
    expect(parseCube48OptOutputLine(echoedScramble)).toEqual({
      kind: 'ignored',
      raw: echoedScramble,
    });

    for (const noise of ['', '   ', 'Initializing tables...', 'threads=4']) {
      expect(parseCube48OptOutputLine(noise)).toEqual({
        kind: 'ignored',
        raw: noise,
      });
    }
  });
});

// ===========================================================================
// T04: Chunked 64 MiB IndexedDB Table Cache (tableCache.ts)
// ===========================================================================

describe('T04: tableCache (64 MiB chunked IndexedDB persistence)', () => {
  it('exports exact DB name, 64 MiB chunk size, and deterministic cache keys', () => {
    expect(TABLE_CACHE_DB_NAME).toBe('turn20_cubeopt_tables_v1');
    expect(TABLE_CACHE_DB_VERSION).toBe(1);
    expect(TABLE_CACHE_CHUNK_BYTES).toBe(64 * 1024 * 1024);
    expect(TABLE_CACHE_META_STORE).toBe('meta');
    expect(TABLE_CACHE_CHUNKS_STORE).toBe('chunks');
    expect(makeTableCacheKey('h48prun01.dat', 30401280)).toBe('h48prun01.dat:30401280');
    expect(makeTableCacheKey('h48prun31h3.dat', 243210240)).toBe(
      'h48prun31h3.dat:243210240',
    );
  });

  it('persists and restores multi-chunk SharedArrayBuffer-backed slices into plain ArrayBuffer chunks', async () => {
    const harness = createFakeIdbHarness();
    const cache = createIndexedDbTableCache({
      indexedDB: harness.indexedDB,
      chunkBytes: 16,
    });

    // Simulate WASM HEAPU8 backed by SharedArrayBuffer with non-zero offset
    const sourceSab = new SharedArrayBuffer(128);
    const sourceHeap = new Uint8Array(sourceSab);
    sourceHeap.fill(0xaa);
    const tableOffset = 17;
    const tableLength = 53; // 4 chunks: 16 + 16 + 16 + 5
    const expected = new Uint8Array(tableLength);
    for (let i = 0; i < tableLength; i += 1) {
      const value = (i * 37 + 11) & 0xff;
      sourceHeap[tableOffset + i] = value;
      expected[i] = value;
    }

    const persisted = await cache.persistFrom(
      'h48prun01.dat',
      sourceHeap,
      tableOffset,
      tableLength,
    );
    expect(persisted).toBe(true);
    expect(harness.getChunkPutCount()).toBe(4);

    // Every stored Uint8Array chunk MUST be backed by a plain ArrayBuffer, never SharedArrayBuffer
    const storedChunks = harness.getStoredChunks();
    expect(storedChunks.size).toBe(4);
    for (const record of storedChunks.values()) {
      const arrays: Uint8Array[] = [];
      collectUint8Arrays(record, arrays);
      expect(arrays.length).toBeGreaterThanOrEqual(1);
      for (const arr of arrays) {
        expect(arr.buffer).toBeInstanceOf(ArrayBuffer);
        expect(arr.buffer).not.toBeInstanceOf(SharedArrayBuffer);
      }
    }

    // Mutate source SAB to prove zero aliasing with cached chunks
    sourceHeap.fill(0x00);

    // Restore into a fresh SharedArrayBuffer-backed target heap at a different offset
    const targetSab = new SharedArrayBuffer(128);
    const targetHeap = new Uint8Array(targetSab);
    targetHeap.fill(0xee);
    const restoreOffset = 9;

    const restored = await cache.restoreInto(
      'h48prun01.dat',
      tableLength,
      targetHeap,
      restoreOffset,
    );
    expect(restored).toBe(true);

    // Surrounding sentinel bytes must remain untouched
    for (let i = 0; i < restoreOffset; i += 1) {
      expect(targetHeap[i]).toBe(0xee);
    }
    for (let i = restoreOffset + tableLength; i < targetHeap.byteLength; i += 1) {
      expect(targetHeap[i]).toBe(0xee);
    }
    assertBytesEqual(
      targetHeap.subarray(restoreOffset, restoreOffset + tableLength),
      expected,
    );

    // Exact byteLength mismatch must fail cleanly without throwing
    const mismatchTarget = new Uint8Array(tableLength + 10);
    expect(await cache.restoreInto('h48prun01.dat', tableLength - 1, mismatchTarget, 0)).toBe(
      false,
    );
    expect(await cache.restoreInto('h48prun01.dat', tableLength + 1, mismatchTarget, 0)).toBe(
      false,
    );

    // Out-of-bounds target buffer must return false
    expect(await cache.restoreInto('h48prun01.dat', tableLength, new Uint8Array(10), 0)).toBe(
      false,
    );

    // Delete removes cached table
    await cache.delete('h48prun01.dat', tableLength);
    expect(await cache.restoreInto('h48prun01.dat', tableLength, new Uint8Array(64), 0)).toBe(
      false,
    );

    // Connection hygiene: every opened IDB handle was closed
    expect(harness.getCloseCount()).toBe(harness.getOpenCount());
  });

  it('gracefully returns false without throwing on null IDB, open error, QuotaExceededError, and corrupt/missing chunks', async () => {
    const sample = new Uint8Array(40);
    for (let i = 0; i < sample.byteLength; i += 1) {
      sample[i] = i & 0xff;
    }

    // 1. indexedDB: null
    const nullCache = createIndexedDbTableCache({ indexedDB: null });
    expect(await nullCache.persistFrom('h48prun01.dat', sample)).toBe(false);
    expect(await nullCache.restoreInto('h48prun01.dat', sample.byteLength, new Uint8Array(40))).toBe(
      false,
    );
    await expect(nullCache.delete('h48prun01.dat', sample.byteLength)).resolves.toBeUndefined();

    // 2. IDB open error (blocked / private mode)
    const openFailHarness = createFakeIdbHarness({
      failOpenWith: new DOMException('IndexedDB disabled', 'SecurityError'),
    });
    const openFailCache = createIndexedDbTableCache({
      indexedDB: openFailHarness.indexedDB,
      chunkBytes: 16,
    });
    expect(await openFailCache.persistFrom('h48prun01.dat', sample)).toBe(false);
    expect(
      await openFailCache.restoreInto('h48prun01.dat', sample.byteLength, new Uint8Array(40)),
    ).toBe(false);

    // 3. QuotaExceededError midway through chunk writes -> returns false & leaves no valid manifest
    const quotaHarness = createFakeIdbHarness({
      failChunkPutAtIndex: 1,
      chunkPutError: new DOMException('Quota exceeded', 'QuotaExceededError'),
    });
    const quotaCache = createIndexedDbTableCache({
      indexedDB: quotaHarness.indexedDB,
      chunkBytes: 16,
    });
    expect(await quotaCache.persistFrom('h48prun01.dat', sample)).toBe(false);
    expect(
      await quotaCache.restoreInto('h48prun01.dat', sample.byteLength, new Uint8Array(40)),
    ).toBe(false);
    expect(quotaHarness.getCloseCount()).toBe(quotaHarness.getOpenCount());

    // 4. Missing/corrupt chunk in backing store -> restoreInto returns false cleanly
    const corruptHarness = createFakeIdbHarness();
    const corruptCache = createIndexedDbTableCache({
      indexedDB: corruptHarness.indexedDB,
      chunkBytes: 16,
    });
    expect(await corruptCache.persistFrom('h48prun01.dat', sample)).toBe(true);
    const chunksMap = corruptHarness.getStoredChunks();
    const firstChunkKey = [...chunksMap.keys()][0];
    expect(firstChunkKey).toBeDefined();
    if (firstChunkKey !== undefined) {
      chunksMap.delete(firstChunkKey);
    }
    expect(
      await corruptCache.restoreInto('h48prun01.dat', sample.byteLength, new Uint8Array(40)),
    ).toBe(false);
    expect(corruptHarness.getCloseCount()).toBe(corruptHarness.getOpenCount());
  });
});

// ===========================================================================
// T05: optimal.worker.ts Zero-Cheat Bridge, URL Helpers & IDB Integration
// ===========================================================================

describe('T05: optimal.worker.ts Zero-Cheat FaceletString bridge, URL helpers & IDB cache', () => {
  it('resolves Vite-safe public /wasm/cubeopt URLs and locateFile paths', () => {
    expect(resolveOptimalModuleUrl('cube48opt1', 'https://turn20.local')).toBe(
      'https://turn20.local/wasm/cubeopt/cube48opt1.mjs',
    );
    expect(resolveOptimalModuleUrl('cube48opt3', 'http://localhost:5173')).toBe(
      'http://localhost:5173/wasm/cubeopt/cube48opt3.mjs',
    );

    const locate = createOptimalLocateFile('https://turn20.local');
    expect(locate('cube48opt1.wasm')).toBe(
      'https://turn20.local/wasm/cubeopt/cube48opt1.wasm',
    );
    expect(locate('cube48opt3.wasm')).toBe(
      'https://turn20.local/wasm/cubeopt/cube48opt3.wasm',
    );

    expect(
      resolveOptimalModuleUrl('cube48opt1', 'https://tirthamouli.github.io', '/turn_twenty/'),
    ).toBe('https://tirthamouli.github.io/turn_twenty/wasm/cubeopt/cube48opt1.mjs');
    expect(
      resolveOptimalModuleUrl('cube48opt3', 'https://tirthamouli.github.io', '/turn_twenty'),
    ).toBe('https://tirthamouli.github.io/turn_twenty/wasm/cubeopt/cube48opt3.mjs');

    const locateSubpath = createOptimalLocateFile(
      'https://tirthamouli.github.io',
      '/turn_twenty/',
    );
    expect(locateSubpath('cube48opt1.wasm')).toBe(
      'https://tirthamouli.github.io/turn_twenty/wasm/cubeopt/cube48opt1.wasm',
    );
    expect(locateSubpath('cube48opt3.wasm')).toBe(
      'https://tirthamouli.github.io/turn_twenty/wasm/cubeopt/cube48opt3.wasm',
    );
  });

  it('bridges history-stripped random-state FaceletStrings via Kociemba -> invertMoves -> solve_scramble with live progress and Core verification', async () => {
    const rng = createMulberry32(0xc1600005);
    const testFacelets: FaceletString[] = [
      toFacelets(generateRandomStateCube(rng)),
      toFacelets(generateRandomStateCube(rng)),
      toFacelets(generateRandomStateCube(rng)),
    ];

    let activeExpectedFacelets: FaceletString = SOLVED_FACELETS;
    let loadFactoryCalls = 0;
    const wasm = createMockWasmFactory({
      onSolveScramble(scramble, nThreads, maxSolutions) {
        expect(maxSolutions).toBeGreaterThanOrEqual(1);
        expect(nThreads).toBe(4);
        // Zero-Cheat invariant: applying the worker-generated canonical scramble to a solved cube
        // MUST reproduce the exact history-stripped input FaceletString!
        const reconstructed = toFacelets(
          applyMoves(createSolvedCube(), parseMoves(scramble)),
        );
        expect(reconstructed).toBe(activeExpectedFacelets);
      },
    });

    const idb = createFakeIdbHarness();
    const tableCache = createIndexedDbTableCache({
      indexedDB: idb.indexedDB,
      chunkBytes: 16,
    });

    const posted: OptimalWorkerResponse[] = [];
    const deps: OptimalWorkerDependencies = {
      loadModuleFactory: (tier: WasmTier) => {
        expect(tier).toBe('cube48opt1');
        loadFactoryCalls += 1;
        return Promise.resolve(wasm.factory);
      },
      tableCache,
      getOrigin: () => 'https://turn20.local',
      hardwareConcurrency: 4,
    };

    const handler = createOptimalWorkerHandler((msg) => {
      posted.push(msg);
    }, deps);

    for (let i = 0; i < testFacelets.length; i += 1) {
      const facelets = testFacelets[i];
      if (facelets === undefined) {
        throw new Error('Missing random-state facelets fixture');
      }
      activeExpectedFacelets = facelets;
      posted.length = 0;

      await handler({
        type: 'solve',
        requestId: i + 1,
        facelets,
        tier: 'cube48opt1',
        threads: 4,
      });

      const searchProgress = posted.filter(
        (m): m is Extract<OptimalWorkerResponse, { readonly type: 'progress' }> =>
          m.type === 'progress' && m.progress.phase === 'searching',
      );
      expect(searchProgress.length).toBeGreaterThanOrEqual(2);
      expect(searchProgress.some((m) => m.progress.currentDepth === 10)).toBe(true);
      expect(
        searchProgress.some(
          (m) =>
            m.progress.currentDepth === 14 &&
            m.progress.nodesExplored === 436665,
        ),
      ).toBe(true);

      const resultMsg = posted.find(
        (m): m is Extract<OptimalWorkerResponse, { readonly type: 'result' }> =>
          m.type === 'result',
      );
      expect(resultMsg).toBeDefined();
      if (resultMsg === undefined) {
        throw new Error('Expected result message from optimal worker');
      }
      expect(resultMsg.requestId).toBe(i + 1);
      expect(resultMsg.tier).toBe('cube48opt1');
      expect(resultMsg.result.mode).toBe('optimal');
      expect(resultMsg.result.isProvablyOptimal).toBe(true);
      expect(resultMsg.result.moveCount).toBe(resultMsg.result.moves.length);
      expect(
        isSolved(applyMoves(fromFacelets(facelets), resultMsg.result.moves)),
      ).toBe(true);
    }

    // WASM module initialized once and reused across all 3 solves
    expect(loadFactoryCalls).toBe(1);
    expect(wasm.solveCalls).toHaveLength(3);
  });

  it('rejects invalid facelets without loading WASM, shortcuts solved cubes, and rejects tampered WASM output', async () => {
    let loadCalls = 0;
    const tamperedWasm = createMockWasmFactory({
      tamperSolution: 'R U',
    });

    const posted: OptimalWorkerResponse[] = [];
    const handler = createOptimalWorkerHandler(
      (msg) => {
        posted.push(msg);
      },
      {
        loadModuleFactory: () => {
          loadCalls += 1;
          return Promise.resolve(tamperedWasm.factory);
        },
        tableCache: createIndexedDbTableCache({ indexedDB: null }),
        getOrigin: () => 'https://turn20.local',
      },
    );

    // 1. Invalid facelets -> INVALID_FACELETS without loading WASM
    await handler({
      type: 'solve',
      requestId: 10,
      facelets: 'TOO_SHORT',
      tier: 'cube48opt1',
    });
    expect(loadCalls).toBe(0);
    const invalidMsg = posted.find((m) => m.type === 'error');
    expect(invalidMsg?.type).toBe('error');
    if (invalidMsg?.type === 'error') {
      expect(invalidMsg.code).toBe('INVALID_FACELETS');
    }

    // 2. SOLVED_FACELETS shortcut -> solved in 0 moves without calling solve_scramble
    posted.length = 0;
    await handler({
      type: 'solve',
      requestId: 11,
      facelets: SOLVED_FACELETS,
      tier: 'cube48opt1',
    });
    expect(tamperedWasm.solveCalls).toHaveLength(0);
    const solvedRes = posted.find(
      (m): m is Extract<OptimalWorkerResponse, { readonly type: 'result' }> =>
        m.type === 'result',
    );
    expect(solvedRes?.result).toEqual({
      mode: 'optimal',
      moves: [],
      moveCount: 0,
      solveTimeMs: 0,
      isProvablyOptimal: true,
    });

    // 3. Tampered WASM output fails Core verification -> SEARCH_FAILED
    posted.length = 0;
    const checkerboard = createClassicPresetCube('checkerboard');
    await handler({
      type: 'solve',
      requestId: 12,
      facelets: checkerboard.facelets,
      tier: 'cube48opt1',
    });
    expect(loadCalls).toBe(1);
    const tamperedErr = posted.find((m) => m.type === 'error');
    expect(tamperedErr?.type).toBe('error');
    if (tamperedErr?.type === 'error') {
      expect(tamperedErr.code).toBe('SEARCH_FAILED');
    }
  });

  it('handles IDB cache miss (has->init(1,n)->persist), IDB cache hit (has->restoreInto->init(1,n)), checksum mismatch fresh-module recovery, and attachOptimalWorker', async () => {
    const idb = createFakeIdbHarness();
    const baseCache = createIndexedDbTableCache({
      indexedDB: idb.indexedDB,
      chunkBytes: 16,
    });

    let hasCalls = 0;
    let restoreCalls = 0;
    let persistCalls = 0;
    let deleteCalls = 0;
    const spyCache: TableCache = {
      has(tableName, expectedByteLength) {
        hasCalls += 1;
        return baseCache.has(tableName, expectedByteLength);
      },
      restoreInto(tableName, expectedByteLength, target, byteOffset) {
        restoreCalls += 1;
        return baseCache.restoreInto(tableName, expectedByteLength, target, byteOffset);
      },
      persistFrom(tableName, source, byteOffset, byteLength) {
        persistCalls += 1;
        return baseCache.persistFrom(tableName, source, byteOffset, byteLength);
      },
      delete(tableName, byteLength) {
        deleteCalls += 1;
        return baseCache.delete(tableName, byteLength);
      },
    };

    // Pass 1: Cache miss -> has(false) -> init(1, 4) without _get_mem_ptr -> persistFrom
    const wasm1 = createMockWasmFactory();
    const posted1: OptimalWorkerResponse[] = [];
    const handler1 = createOptimalWorkerHandler(
      (msg) => {
        posted1.push(msg);
      },
      {
        loadModuleFactory: () => Promise.resolve(wasm1.factory),
        tableCache: spyCache,
        getOrigin: () => 'https://turn20.local',
        hardwareConcurrency: 4,
      },
    );
    await handler1({ type: 'init', requestId: 1, tier: 'cube48opt1', threads: 4 });
    expect(hasCalls).toBe(1);
    expect(restoreCalls).toBe(0);
    expect(persistCalls).toBe(1);
    expect(deleteCalls).toBe(0);
    expect(wasm1.initCalls).toEqual([
      { mode: 1, nThreads: 4, extMemAllocatedBeforeInit: false },
    ]);
    const ready1 = posted1.find((m) => m.type === 'ready');
    expect(ready1?.type).toBe('ready');

    // Pass 2: Fresh worker sharing the populated IDB -> cache hit -> restoreInto + init(1, 4), cachedInIndexedDb: true
    const wasm2 = createMockWasmFactory();
    const scope2 = createMockOptimalWorkerScope();
    const detach = attachOptimalWorker(scope2, {
      loadModuleFactory: () => Promise.resolve(wasm2.factory),
      tableCache: spyCache,
      getOrigin: () => 'https://turn20.local',
      hardwareConcurrency: 4,
    });
    expect(scope2.listenerCount()).toBe(1);
    scope2.dispatch({ type: 'init', requestId: 2, tier: 'cube48opt1', threads: 4 });
    for (
      let tick = 0;
      tick < 100 &&
      !scope2.posted.some((m) => m.type === 'ready' || m.type === 'error');
      tick += 1
    ) {
      await flushMicrotasks(4);
    }

    expect(hasCalls).toBe(2);
    expect(restoreCalls).toBe(1);
    expect(persistCalls).toBe(1); // Not re-persisted on clean cache hit
    expect(deleteCalls).toBe(0);
    expect(wasm2.initCalls).toEqual([
      { mode: 0, nThreads: 4, extMemAllocatedBeforeInit: true },
    ]);
    const restoredBytes = wasm2.getObservedRestoredBytes();
    expect(restoredBytes).not.toBeNull();
    if (restoredBytes !== null) {
      assertBytesEqual(restoredBytes, wasm2.expectedTableBytes);
    }
    const ready2 = scope2.posted.find((m) => m.type === 'ready');
    expect(ready2?.type).toBe('ready');
    if (ready2?.type === 'ready') {
      expect(ready2.cachedInIndexedDb).toBe(true);
    }
    detach();
    expect(scope2.listenerCount()).toBe(0);

    // Pass 3: Checksum mismatch after restoreInto -> delete + fresh module #2 init(1, 4) + re-persist
    const wasm3 = createMockWasmFactory({ checksumMismatchOnLoadFromMem: true });
    const posted3: OptimalWorkerResponse[] = [];
    const handler3 = createOptimalWorkerHandler(
      (msg) => {
        posted3.push(msg);
      },
      {
        loadModuleFactory: () => Promise.resolve(wasm3.factory),
        tableCache: spyCache,
        getOrigin: () => 'https://turn20.local',
        hardwareConcurrency: 4,
      },
    );
    await handler3({ type: 'init', requestId: 3, tier: 'cube48opt1', threads: 4 });
    expect(hasCalls).toBe(3);
    expect(restoreCalls).toBe(2);
    expect(deleteCalls).toBe(1);
    expect(wasm3.getInstanceCount()).toBe(2);
    expect(wasm3.initCalls).toEqual([
      { mode: 0, nThreads: 4, extMemAllocatedBeforeInit: true },
      { mode: 1, nThreads: 4, extMemAllocatedBeforeInit: false },
    ]);
    expect(persistCalls).toBe(2);
    const ready3 = posted3.find((m) => m.type === 'ready');
    expect(ready3?.type).toBe('ready');
  });
});

// ===========================================================================
// T06: OptimalSolverAdapter Lifecycle & < 100ms Hard Cancel
// ===========================================================================

describe('T06: OptimalSolverAdapter lazy lifecycle, capability guard & < 100ms hard cancel', () => {
  it('stays lazy on construct, solved shortcut, unsupported COOP/COEP, and invalid facelets', async () => {
    let createCalls = 0;
    const unsupportedAdapter = new OptimalSolverAdapter({
      capabilities: makeUnsupportedCaps('CROSS_ORIGIN_ISOLATION_REQUIRED'),
      createWorker: () => {
        createCalls += 1;
        return new MockOptimalWorker();
      },
    });
    expect(createCalls).toBe(0);
    expect(unsupportedAdapter.mode).toBe('optimal');
    expect(unsupportedAdapter.getCapabilities().supported).toBe(false);
    expect(unsupportedAdapter.isTableCachedInIndexedDb()).toBe(false);

    const initErr = await captureRejectedError(unsupportedAdapter.init());
    expect(initErr).toBeInstanceOf(OptimalSolverError);
    if (initErr instanceof OptimalSolverError) {
      expect(initErr.code).toBe('OPTIMAL_UNSUPPORTED');
      expect(initErr.unsupportedReason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    }

    const solveErr = await captureRejectedError(
      unsupportedAdapter.solve(createClassicPresetCube('checkerboard').facelets, {
        signal: new AbortController().signal,
      }),
    );
    expect(solveErr).toBeInstanceOf(OptimalSolverError);
    if (solveErr instanceof OptimalSolverError) {
      expect(solveErr.code).toBe('OPTIMAL_UNSUPPORTED');
      expect(solveErr.unsupportedReason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    }
    expect(createCalls).toBe(0);

    // Supported adapter: still 0 workers for construct, SOLVED_FACELETS, and INVALID_FACELETS
    const supportedAdapter = new OptimalSolverAdapter({
      capabilities: makeSupportedCaps({ defaultTier: 'cube48opt3' }),
      createWorker: () => {
        createCalls += 1;
        return new MockOptimalWorker();
      },
    });
    expect(supportedAdapter.getActiveTier()).toBe('cube48opt3');

    const progressEvents: SolveProgress[] = [];
    const solvedRes = await supportedAdapter.solve(SOLVED_FACELETS, {
      signal: new AbortController().signal,
      onProgress: (p) => {
        progressEvents.push(p);
      },
    });
    expect(solvedRes).toEqual({
      mode: 'optimal',
      moves: [],
      moveCount: 0,
      solveTimeMs: 0,
      isProvablyOptimal: true,
    });
    expect(progressEvents.some((p) => p.phase === 'done')).toBe(true);
    expect(createCalls).toBe(0);

    const invalidErr = await captureRejectedError(
      supportedAdapter.solve('BAD_FACELETS', {
        signal: new AbortController().signal,
      }),
    );
    expect(invalidErr).toBeInstanceOf(OptimalSolverError);
    if (invalidErr instanceof OptimalSolverError) {
      expect(invalidErr.code).toBe('INVALID_FACELETS');
      expect(invalidErr.validationCode).toBe('INVALID_LENGTH');
    }
    expect(createCalls).toBe(0);

    supportedAdapter.dispose();
  });

  it('hard-cancels an in-flight search via worker.terminate() in < 100ms and lazily respawns on next solve', async () => {
    const checkerboard = createClassicPresetCube('checkerboard');
    const workers: MockOptimalWorker[] = [];
    let spawnCount = 0;

    const adapter = new OptimalSolverAdapter({
      capabilities: makeSupportedCaps({ defaultTier: 'cube48opt1' }),
      createWorker: () => {
        spawnCount += 1;
        const currentSpawn = spawnCount;
        const worker = new MockOptimalWorker((req, selfWorker) => {
          if (req.type === 'init') {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'ready',
                requestId: req.requestId,
                tier: req.tier,
                cachedInIndexedDb: currentSpawn >= 2,
                initTimeMs: 12,
              });
            });
            return;
          }
          // First worker intentionally hangs forever during search
          if (currentSpawn === 1) {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'progress',
                requestId: req.requestId,
                progress: {
                  phase: 'searching',
                  currentDepth: 11,
                  nodesExplored: 4200,
                  elapsedMs: 15,
                },
              });
            });
            return;
          }
          // Second worker completes cleanly
          queueMicrotask(() => {
            selfWorker.emitMessage({
              type: 'progress',
              requestId: req.requestId,
              progress: {
                phase: 'searching',
                currentDepth: 6,
                nodesExplored: 90,
                elapsedMs: 4,
              },
              cachedInIndexedDb: true,
            });
            selfWorker.emitMessage({
              type: 'result',
              requestId: req.requestId,
              tier: req.tier,
              cachedInIndexedDb: true,
              result: {
                mode: 'optimal',
                moves: ['U2', 'D2', 'R2', 'L2', 'F2', 'B2'],
                moveCount: 6,
                solveTimeMs: 5,
                isProvablyOptimal: true,
              },
            });
          });
        });
        workers.push(worker);
        return worker;
      },
    });

    const progress1: SolveProgress[] = [];
    const controller1 = new AbortController();
    const hungPromise = adapter.solve(checkerboard.facelets, {
      signal: controller1.signal,
      onProgress: (p) => {
        progress1.push(p);
      },
    });

    await flushMicrotasks(12);
    expect(workers).toHaveLength(1);
    const firstWorker = workers[0];
    if (firstWorker === undefined) {
      throw new Error('Expected first worker to be created');
    }
    expect(firstWorker.sent.some((m) => m.type === 'solve')).toBe(true);
    expect(progress1.some((p) => p.phase === 'searching' && p.currentDepth === 11)).toBe(true);

    // Measure hard-cancel latency
    const t0 = performance.now();
    controller1.abort();
    const abortErr = await captureRejectedError(hungPromise);
    const cancelMs = performance.now() - t0;

    expect(isAbortError(abortErr)).toBe(true);
    expect(cancelMs).toBeLessThan(100);
    expect(firstWorker.getTerminateCalls()).toBe(1);
    expect(firstWorker.getMessageListenerCount()).toBe(0);
    expect(firstWorker.getErrorListenerCount()).toBe(0);

    // Subsequent solve lazily spawns worker #2 and succeeds
    const progress2: SolveProgress[] = [];
    const res2 = await adapter.solve(checkerboard.facelets, {
      signal: new AbortController().signal,
      onProgress: (p) => {
        progress2.push(p);
      },
    });
    expect(spawnCount).toBe(2);
    expect(res2.mode).toBe('optimal');
    expect(res2.isProvablyOptimal).toBe(true);
    expect(res2.moveCount).toBe(6);
    expect(isSolved(applyMoves(fromFacelets(checkerboard.facelets), res2.moves))).toBe(true);
    expect(adapter.isTableCachedInIndexedDb()).toBe(true);
    expect(progress2.some((p) => p.phase === 'searching' && p.currentDepth === 6)).toBe(true);

    adapter.dispose();
  });

  it('hard-cancels during init, recovers from worker errors, and tears down cleanly on dispose()', async () => {
    const checkerboard = createClassicPresetCube('checkerboard');
    const workers: MockOptimalWorker[] = [];
    let spawnCount = 0;

    const adapter = new OptimalSolverAdapter({
      capabilities: makeSupportedCaps(),
      createWorker: () => {
        spawnCount += 1;
        const currentSpawn = spawnCount;
        const worker = new MockOptimalWorker((req, selfWorker) => {
          if (currentSpawn === 1) {
            // Never resolves init -> tests abort during init
            return;
          }
          if (currentSpawn === 2) {
            if (req.type === 'init') {
              queueMicrotask(() => {
                selfWorker.emitMessage({
                  type: 'ready',
                  requestId: req.requestId,
                  tier: req.tier,
                  cachedInIndexedDb: false,
                  initTimeMs: 5,
                });
              });
              return;
            }
            // Crash worker on solve
            queueMicrotask(() => {
              selfWorker.emitError({ message: 'WASM trap: unreachable' });
            });
            return;
          }
          // Spawn #3 succeeds
          if (req.type === 'init') {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'ready',
                requestId: req.requestId,
                tier: req.tier,
                cachedInIndexedDb: true,
                initTimeMs: 3,
              });
            });
            return;
          }
          queueMicrotask(() => {
            selfWorker.emitMessage({
              type: 'result',
              requestId: req.requestId,
              tier: req.tier,
              cachedInIndexedDb: true,
              result: {
                mode: 'optimal',
                moves: ['U2', 'D2', 'R2', 'L2', 'F2', 'B2'],
                moveCount: 6,
                solveTimeMs: 4,
                isProvablyOptimal: true,
              },
            });
          });
        });
        workers.push(worker);
        return worker;
      },
    });

    // 1. Abort during init
    const acInit = new AbortController();
    const initAbortPromise = adapter.solve(checkerboard.facelets, { signal: acInit.signal });
    await flushMicrotasks(6);
    const t0 = performance.now();
    acInit.abort();
    const initAbortErr = await captureRejectedError(initAbortPromise);
    expect(isAbortError(initAbortErr)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(workers[0]?.getTerminateCalls()).toBe(1);

    // 2. Worker crash during solve -> OptimalSolverError('WORKER_ERROR') + terminate
    const crashErr = await captureRejectedError(
      adapter.solve(checkerboard.facelets, { signal: new AbortController().signal }),
    );
    expect(crashErr).toBeInstanceOf(OptimalSolverError);
    if (crashErr instanceof OptimalSolverError) {
      expect(crashErr.code).toBe('WORKER_ERROR');
    }
    expect(workers[1]?.getTerminateCalls()).toBe(1);

    // 3. Recovery on next solve -> spawns worker #3 and succeeds
    const recovered = await adapter.solve(checkerboard.facelets, {
      signal: new AbortController().signal,
    });
    expect(spawnCount).toBe(3);
    expect(recovered.moveCount).toBe(6);

    // 4. dispose() terminates active worker and rejects subsequent calls
    adapter.dispose();
    adapter.dispose(); // idempotent
    expect(workers[2]?.getTerminateCalls()).toBe(1);

    const afterDisposeInit = await captureRejectedError(adapter.init());
    expect(afterDisposeInit).toBeInstanceOf(OptimalSolverError);

    const afterDisposeSolve = await captureRejectedError(
      adapter.solve(checkerboard.facelets, { signal: new AbortController().signal }),
    );
    expect(afterDisposeSolve).toBeInstanceOf(OptimalSolverError);
  });
});

// ===========================================================================
// T07: SolverOrchestrator & src/solvers Barrel
// ===========================================================================

describe('T07: SolverOrchestrator via src/solvers barrel, lazy Optimal & single-flight', () => {
  it('exports the full Layer 2 public API via src/solvers barrel', () => {
    expect(typeof SolverOrchestrator).toBe('function');
    expect(typeof KociembaSolverAdapter).toBe('function');
    expect(typeof KociembaSolverError).toBe('function');
    expect(typeof OptimalSolverAdapter).toBe('function');
    expect(typeof OptimalSolverError).toBe('function');
    expect(typeof checkOptimalCapabilities).toBe('function');
    expect(typeof selectDefaultWasmTier).toBe('function');
    expect(typeof selectOptimalThreadCount).toBe('function');
    expect(typeof parseCube48OptOutputLine).toBe('function');
    expect(typeof createAbortError).toBe('function');
    expect(typeof isAbortError).toBe('function');
    expect(typeof createIndexedDbTableCache).toBe('function');
    expect(typeof makeTableCacheKey).toBe('function');
    expect(OPTIMAL_WASM_TIERS).toEqual(['cube48opt1', 'cube48opt3']);
    expect(TABLE_CACHE_DB_NAME).toBe('turn20_cubeopt_tables_v1');
    expect(TABLE_CACHE_CHUNK_BYTES).toBe(64 * 1024 * 1024);
  });

  it('keeps Fast Kociemba 100% functional without spawning Optimal when COOP/COEP is unavailable', async () => {
    let optimalWorkerCreates = 0;
    const rng = createMulberry32(0xc1600007);
    const randomFacelets = toFacelets(generateRandomStateCube(rng));

    const createRealKociembaWorker = (): WorkerLike => {
      const worker = new MockFastWorker((req) => {
        queueMicrotask(() => {
          handler(req);
        });
      });
      const handler = createKociembaWorkerHandler((res) => {
        worker.emitMessage(res);
      });
      return worker;
    };

    const options: SolverOrchestratorOptions = {
      createFastWorker: createRealKociembaWorker,
      createOptimalWorker: () => {
        optimalWorkerCreates += 1;
        return new MockOptimalWorker();
      },
      capabilities: makeUnsupportedCaps('CROSS_ORIGIN_ISOLATION_REQUIRED'),
    };
    const orchestrator = new SolverOrchestrator(options);

    const caps: SolverCapabilities = orchestrator.getCapabilities();
    expect(caps.fast.supported).toBe(true);
    expect(caps.optimal.supported).toBe(false);
    expect(caps.optimal.reason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    expect(orchestrator.isSolving()).toBe(false);
    expect(orchestrator.getActiveMode()).toBeNull();
    expect(orchestrator.isOptimalTableCached()).toBe(false);

    // Fast solve works end-to-end with real Kociemba worker
    const fastResult = await orchestrator.solve('fast', randomFacelets);
    expect(fastResult.mode).toBe('fast');
    expect(fastResult.isProvablyOptimal).toBe(false);
    expect(isSolved(applyMoves(fromFacelets(randomFacelets), fastResult.moves))).toBe(true);
    expect(optimalWorkerCreates).toBe(0);

    // Optimal init & solve reject cleanly with OPTIMAL_UNSUPPORTED and never spawn a worker
    const optInitErr = await captureRejectedError(orchestrator.init('optimal'));
    expect(optInitErr).toBeInstanceOf(OptimalSolverError);
    if (optInitErr instanceof OptimalSolverError) {
      expect(optInitErr.code).toBe('OPTIMAL_UNSUPPORTED');
      expect(optInitErr.unsupportedReason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    }

    const optSolveErr = await captureRejectedError(
      orchestrator.solve('optimal', randomFacelets),
    );
    expect(optSolveErr).toBeInstanceOf(OptimalSolverError);
    if (optSolveErr instanceof OptimalSolverError) {
      expect(optSolveErr.code).toBe('OPTIMAL_UNSUPPORTED');
      expect(optSolveErr.unsupportedReason).toBe('CROSS_ORIGIN_ISOLATION_REQUIRED');
    }
    expect(optimalWorkerCreates).toBe(0);

    orchestrator.dispose();
  });

  it('enforces single-flight cancellation across Fast->Optimal, Optimal->Fast, Optimal->Optimal, and cancelActiveSolve()', async () => {
    const checkerboard = createClassicPresetCube('checkerboard');
    const fastWorkers: MockFastWorker[] = [];
    const optimalWorkers: MockOptimalWorker[] = [];
    let hangNextFast = false;
    let hangNextOptimal = false;

    const orchestrator = new SolverOrchestrator({
      capabilities: makeSupportedCaps({ defaultTier: 'cube48opt1' }),
      createFastWorker: () => {
        const worker = new MockFastWorker((req, selfWorker) => {
          if (req.type === 'init') {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'ready',
                requestId: req.requestId,
                initTimeMs: 2,
              });
            });
            return;
          }
          if (req.type === 'solve' && !hangNextFast) {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'result',
                requestId: req.requestId,
                result: {
                  mode: 'fast',
                  moves: ['U2', 'D2', 'R2', 'L2', 'F2', 'B2'],
                  moveCount: 6,
                  solveTimeMs: 3,
                  isProvablyOptimal: false,
                },
              });
            });
          }
        });
        fastWorkers.push(worker);
        return worker;
      },
      createOptimalWorker: () => {
        const worker = new MockOptimalWorker((req, selfWorker) => {
          if (req.type === 'init') {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'ready',
                requestId: req.requestId,
                tier: req.tier,
                cachedInIndexedDb: true,
                initTimeMs: 4,
              });
            });
            return;
          }
          if (!hangNextOptimal) {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'result',
                requestId: req.requestId,
                tier: req.tier,
                cachedInIndexedDb: true,
                result: {
                  mode: 'optimal',
                  moves: ['U2', 'D2', 'R2', 'L2', 'F2', 'B2'],
                  moveCount: 6,
                  solveTimeMs: 5,
                  isProvablyOptimal: true,
                },
              });
            });
          }
        });
        optimalWorkers.push(worker);
        return worker;
      },
    });

    // Fast-only solve NEVER spawns optimal worker
    const quickFast = await orchestrator.solve('fast', checkerboard.facelets);
    expect(quickFast.mode).toBe('fast');
    expect(optimalWorkers).toHaveLength(0);
    expect(fastWorkers).toHaveLength(1);

    // 1. Fast -> Optimal single-flight superseding
    hangNextFast = true;
    hangNextOptimal = false;
    const pendingFast = orchestrator.solve('fast', checkerboard.facelets);
    await flushMicrotasks(8);
    expect(orchestrator.isSolving()).toBe(true);
    expect(orchestrator.getActiveMode()).toBe('fast');

    const solveOpts: OrchestratorSolveOptions = { wasmTier: 'cube48opt1' };
    const supersedingOptimal = orchestrator.solve(
      'optimal',
      checkerboard.facelets,
      solveOpts,
    );
    const [fastErr, optRes] = await Promise.all([
      captureRejectedError(pendingFast),
      supersedingOptimal,
    ]);
    expect(isAbortError(fastErr)).toBe(true);
    expect(optRes.mode).toBe('optimal');
    expect(optRes.isProvablyOptimal).toBe(true);
    expect(orchestrator.isOptimalTableCached()).toBe(true);
    expect(orchestrator.isSolving()).toBe(false);
    expect(orchestrator.getActiveMode()).toBeNull();

    // 2. Optimal -> Fast single-flight superseding (must terminate hung optimal worker!)
    hangNextOptimal = true;
    hangNextFast = false;
    const pendingOpt1 = orchestrator.solve('optimal', checkerboard.facelets);
    await flushMicrotasks(8);
    expect(orchestrator.isSolving()).toBe(true);
    expect(orchestrator.getActiveMode()).toBe('optimal');
    const hungOptWorker1 = optimalWorkers[optimalWorkers.length - 1];

    const supersedingFast = orchestrator.solve('fast', checkerboard.facelets);
    const [optErr1, fastRes2] = await Promise.all([
      captureRejectedError(pendingOpt1),
      supersedingFast,
    ]);
    expect(isAbortError(optErr1)).toBe(true);
    expect(hungOptWorker1?.getTerminateCalls()).toBe(1);
    expect(fastRes2.mode).toBe('fast');
    expect(orchestrator.isSolving()).toBe(false);
    expect(orchestrator.getActiveMode()).toBeNull();

    // 3. Optimal -> Optimal single-flight superseding
    hangNextOptimal = true;
    const pendingOpt2 = orchestrator.solve('optimal', checkerboard.facelets);
    await flushMicrotasks(8);
    const hungOptWorker2 = optimalWorkers[optimalWorkers.length - 1];

    hangNextOptimal = false;
    const supersedingOpt = orchestrator.solve('optimal', checkerboard.facelets);
    const [optErr2, optRes3] = await Promise.all([
      captureRejectedError(pendingOpt2),
      supersedingOpt,
    ]);
    expect(isAbortError(optErr2)).toBe(true);
    expect(hungOptWorker2?.getTerminateCalls()).toBe(1);
    expect(optRes3.mode).toBe('optimal');

    // 4. Explicit cancelActiveSolve() cancels in-flight Optimal solve in < 100ms
    hangNextOptimal = true;
    const pendingOpt3 = orchestrator.solve('optimal', checkerboard.facelets);
    await flushMicrotasks(8);
    const hungOptWorker3 = optimalWorkers[optimalWorkers.length - 1];

    const t0 = performance.now();
    orchestrator.cancelActiveSolve();
    const cancelErr = await captureRejectedError(pendingOpt3);
    expect(isAbortError(cancelErr)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(100);
    expect(hungOptWorker3?.getTerminateCalls()).toBe(1);
    expect(orchestrator.isSolving()).toBe(false);
    expect(orchestrator.getActiveMode()).toBeNull();

    // 5. External AbortSignal cancels active Optimal solve cleanly
    hangNextOptimal = true;
    const extAc = new AbortController();
    const pendingOpt4 = orchestrator.solve('optimal', checkerboard.facelets, {
      signal: extAc.signal,
    });
    await flushMicrotasks(8);
    const hungOptWorker4 = optimalWorkers[optimalWorkers.length - 1];
    extAc.abort();
    const extErr = await captureRejectedError(pendingOpt4);
    expect(isAbortError(extErr)).toBe(true);
    expect(hungOptWorker4?.getTerminateCalls()).toBe(1);
    expect(orchestrator.isSolving()).toBe(false);
    expect(orchestrator.getActiveMode()).toBeNull();

    orchestrator.dispose();
  });

  it('dispose() cancels active solve, disposes both adapters, and rejects subsequent calls', async () => {
    const checkerboard = createClassicPresetCube('checkerboard');
    let fastDisposed = 0;
    let optimalDisposed = 0;
    let optimalTouched = 0;
    const seenFacelets: FaceletString[] = [];
    const pendingResolvers: ((result: SolveResult) => void)[] = [];

    const createStubAdapter = (mode: SolverMode): SolverAdapter => ({
      mode,
      init() {
        if (mode === 'optimal') {
          optimalTouched += 1;
        }
        return Promise.resolve();
      },
      solve(facelets: FaceletString, options: SolveOptions): Promise<SolveResult> {
        seenFacelets.push(facelets);
        if (mode === 'optimal') {
          optimalTouched += 1;
        }
        return new Promise<SolveResult>((resolve, reject) => {
          pendingResolvers.push(resolve);
          const onAbort = (): void => {
            reject(createAbortError('Stub aborted'));
          };
          if (options.signal.aborted) {
            onAbort();
            return;
          }
          options.signal.addEventListener('abort', onAbort, { once: true });
        });
      },
      dispose() {
        if (mode === 'fast') {
          fastDisposed += 1;
        } else {
          optimalDisposed += 1;
        }
      },
    });

    const orchestrator = new SolverOrchestrator({
      fastAdapter: createStubAdapter('fast'),
      optimalAdapter: createStubAdapter('optimal'),
      capabilities: makeSupportedCaps(),
    });

    const inFlight = orchestrator.solve('fast', checkerboard.facelets);
    await flushMicrotasks(4);
    expect(optimalTouched).toBe(0);
    expect(seenFacelets).toEqual([checkerboard.facelets]);
    expect(pendingResolvers).toHaveLength(1);

    orchestrator.dispose();
    const err = await captureRejectedError(inFlight);
    expect(isAbortError(err)).toBe(true);
    expect(fastDisposed).toBe(1);
    expect(optimalDisposed).toBe(1);
    expect(orchestrator.isSolving()).toBe(false);
    expect(orchestrator.getActiveMode()).toBeNull();

    await expect(orchestrator.init('fast')).rejects.toThrow();
    await expect(orchestrator.solve('fast', checkerboard.facelets)).rejects.toThrow();
    await expect(orchestrator.solve('optimal', checkerboard.facelets)).rejects.toThrow();
  });
});

describe('Module.stdout live depth tracking, buffer cleanup & nGroup=1 ABI', () => {
  function emitStdoutString(
    stdout: ((ch: number | null) => void) | undefined,
    text: string,
  ): void {
    if (stdout === undefined) {
      throw new Error('Expected optimal worker to supply Module.stdout');
    }
    const bytes = new TextEncoder().encode(text);
    for (const byte of bytes) {
      stdout(byte);
    }
  }

  it('emits depth 18 immediately without trailing newline, accumulates nodes, and keeps nGroup === 1', async () => {
    const facelets = toFacelets(applyMoves(createSolvedCube(), parseMoves("R U R' U'")));
    const expectedTable = new Uint8Array(64).fill(7);
    const solveGroupArgs: number[] = [];
    const solveThreadArgs: number[] = [];
    const initThreadArgs: number[] = [];

    const factory: Cube48OptModuleFactory = (options) => {
      const heap = new Uint8Array(128);
      const stdout = options?.stdout;
      const mod: Cube48OptModule = {
        get HEAPU8(): Uint8Array {
          return heap;
        },
        _get_mem_ptr: () => 0,
        get_table_name: () => 'h48prun01.dat',
        get_table_size: () => 64,
        init(mode: number, nThreads: number): number {
          if (mode === 1) {
            initThreadArgs.push(nThreads);
            heap.set(expectedTable, 0);
            emitStdoutString(
              stdout,
              'Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok\n',
            );
          }
          return 0;
        },
        solve_scramble(
          scramble: string,
          nThreads: number,
          nGroup: number,
        ): string {
          solveThreadArgs.push(nThreads);
          solveGroupArgs.push(nGroup);

          emitStdoutString(
            stdout,
            '\rsearching depth 17...419134474/1326 node(s), tt=8801.7 ms\n\rsearching depth 18...',
          );
          const solutionStr = formatMoves(invertMoves(parseMoves(scramble)));
          // No leading newline — matches real inline WASM output after "searching depth N..."
          emitStdoutString(stdout, `Solution found!: ${solutionStr}\n`);
          return solutionStr;
        },
      };
      return Promise.resolve(mod);
    };

    const posted: OptimalWorkerResponse[] = [];
    const handler = createOptimalWorkerHandler(
      (msg) => {
        posted.push(msg);
      },
      {
        loadModuleFactory: () => Promise.resolve(factory),
        tableCache: createIndexedDbTableCache({ indexedDB: null }),
        getOrigin: () => 'https://turn20.local',
        hardwareConcurrency: 20,
        isMobile: false,
      },
    );

    await handler({
      type: 'solve',
      requestId: 1,
      facelets,
      tier: 'cube48opt1',
    });

    // Desktop 20T default picks 16 threads and passes nGroup === 1
    expect(initThreadArgs).toEqual([16]);
    expect(solveThreadArgs).toEqual([16]);
    expect(solveGroupArgs).toEqual([1]);

    const depth18Progress = posted.find(
      (m): m is Extract<OptimalWorkerResponse, { readonly type: 'progress' }> =>
        m.type === 'progress' &&
        m.progress.phase === 'searching' &&
        m.progress.currentDepth === 18,
    );
    expect(depth18Progress).toBeDefined();
    expect(depth18Progress?.progress.nodesExplored).toBe(419_134_474);
    expect(depth18Progress?.progress.message).toBe(
      'Completed depth 17 · exploring depth 18…',
    );
  });

  it('clears unterminated stdout bytes in finally across init() and solve()', async () => {
    const facelets = toFacelets(applyMoves(createSolvedCube(), parseMoves('R U')));
    let solveCallCount = 0;

    const factory: Cube48OptModuleFactory = (options) => {
      const heap = new Uint8Array(128);
      const stdout = options?.stdout;
      const mod: Cube48OptModule = {
        get HEAPU8(): Uint8Array {
          return heap;
        },
        _get_mem_ptr: () => 0,
        get_table_name: () => 'h48prun01.dat',
        get_table_size: () => 64,
        init(mode: number): number {
          if (mode === 1) {
            heap.set(new Uint8Array(64).fill(5), 0);
            // Complete line followed by unterminated junk bytes
            emitStdoutString(
              stdout,
              'Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok\nsearching depth 99',
            );
          }
          return 0;
        },
        solve_scramble(scramble: string): string {
          solveCallCount += 1;
          const solutionStr = formatMoves(invertMoves(parseMoves(scramble)));
          if (solveCallCount === 1) {
            // If init buffer leaked, this would prepend "searching depth 99..."
            emitStdoutString(stdout, `Solution found!: ${solutionStr}\n`);
            // Leave unterminated bytes at end of solve 1
            emitStdoutString(stdout, 'searching depth 88');
          } else {
            // If solve 1 buffer leaked, Solution found! would be corrupted
            emitStdoutString(stdout, `Solution found!: ${solutionStr}\n`);
          }
          return solutionStr;
        },
      };
      return Promise.resolve(mod);
    };

    const posted: OptimalWorkerResponse[] = [];
    const handler = createOptimalWorkerHandler(
      (msg) => {
        posted.push(msg);
      },
      {
        loadModuleFactory: () => Promise.resolve(factory),
        tableCache: createIndexedDbTableCache({ indexedDB: null }),
        getOrigin: () => 'https://turn20.local',
        hardwareConcurrency: 4,
      },
    );

    await handler({
      type: 'solve',
      requestId: 1,
      facelets,
      tier: 'cube48opt1',
    });
    expect(posted.some((m) => m.type === 'result' && m.requestId === 1)).toBe(true);
    expect(
      posted.some(
        (m) => m.type === 'progress' && m.progress.currentDepth === 99,
      ),
    ).toBe(false);

    posted.length = 0;
    await handler({
      type: 'solve',
      requestId: 2,
      facelets,
      tier: 'cube48opt1',
    });
    expect(posted.some((m) => m.type === 'result' && m.requestId === 2)).toBe(true);
    expect(
      posted.some(
        (m) => m.type === 'progress' && m.progress.currentDepth === 88,
      ),
    ).toBe(false);
  });

  it('parses inline Solution found!: on searching lines and handles signed HEAP8 stdout bytes', async () => {
    const inlineParsed = parseCube48OptOutputLine(
      "searching depth 1...sym=8080400...Solution found!: R' ",
    );
    expect(inlineParsed.kind).toBe('solution');
    if (inlineParsed.kind === 'solution') {
      expect(inlineParsed.moves).toEqual(["R'"]);
    }

    const oneMoveFacelets = toFacelets(applyMoves(createSolvedCube(), parseMoves('R')));
    const factory: Cube48OptModuleFactory = (options) => {
      const heap = new Uint8Array(128);
      const stdout = options?.stdout;
      const emitSigned = (text: string): void => {
        if (stdout === undefined) {
          throw new Error('Expected optimal worker to supply Module.stdout');
        }
        const bytes = new Int8Array(new TextEncoder().encode(text).buffer);
        for (const byte of bytes) {
          stdout(byte);
        }
      };
      const mod: Cube48OptModule = {
        get HEAPU8(): Uint8Array {
          return heap;
        },
        _get_mem_ptr: () => 0,
        get_table_name: () => 'h48prun01.dat',
        get_table_size: () => 64,
        init(mode: number): number {
          if (mode === 1) {
            heap.set(new Uint8Array(64).fill(9), 0);
            emitSigned('Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok\n');
          }
          return 0;
        },
        solve_scramble(): string {
          // Real 1-move cube48opt inline format plus signed negative UTF-8 bytes (… = [-30, -128, -90])
          emitSigned("searching depth 1...sym=8080400…Solution found!: R' \n");
          return "R' ";
        },
      };
      return Promise.resolve(mod);
    };

    const posted: OptimalWorkerResponse[] = [];
    const handler = createOptimalWorkerHandler(
      (msg) => {
        posted.push(msg);
      },
      {
        loadModuleFactory: () => Promise.resolve(factory),
        tableCache: createIndexedDbTableCache({ indexedDB: null }),
        getOrigin: () => 'https://turn20.local',
        hardwareConcurrency: 4,
      },
    );

    await handler({
      type: 'solve',
      requestId: 1,
      facelets: oneMoveFacelets,
      tier: 'cube48opt1',
    });

    const resultMsg = posted.find(
      (m): m is Extract<OptimalWorkerResponse, { readonly type: 'result' }> =>
        m.type === 'result',
    );
    expect(resultMsg).toBeDefined();
    expect(resultMsg?.result.moves).toEqual(["R'"]);
    expect(resultMsg?.result.moveCount).toBe(1);
    expect(resultMsg?.result.isProvablyOptimal).toBe(true);
  });

  it('resets tableCachedInIndexedDb when switching WASM tiers and preserves it on same-tier cancel', async () => {
    const facelets = toFacelets(applyMoves(createSolvedCube(), parseMoves("R U R' U'")));
    const messageListeners = new Set<
      (event: { readonly data: OptimalWorkerResponse }) => void
    >();
    let holdInitForTier: WasmTier | null = null;

    const createWorker = (): OptimalWorkerLike => ({
      postMessage(message: OptimalWorkerRequest): void {
        if (message.type === 'init') {
          if (message.tier === holdInitForTier) {
            // Intentionally hold init without posting ready/progress to test pre-progress cancel
            return;
          }
          queueMicrotask(() => {
            for (const listener of messageListeners) {
              listener({
                data: {
                  type: 'ready',
                  requestId: message.requestId,
                  tier: message.tier,
                  cachedInIndexedDb: message.tier === 'cube48opt1',
                  initTimeMs: 2,
                },
              });
            }
          });
          return;
        }
        queueMicrotask(() => {
          for (const listener of messageListeners) {
            listener({
              data: {
                type: 'result',
                requestId: message.requestId,
                tier: message.tier,
                cachedInIndexedDb: message.tier === 'cube48opt1',
                result: {
                  mode: 'optimal',
                  moves: parseMoves("U R U' R'"),
                  moveCount: 4,
                  solveTimeMs: 5,
                  isProvablyOptimal: true,
                },
              },
            });
          }
        });
      },
      addEventListener(type, listener): void {
        if (type === 'message') {
          messageListeners.add(
            listener as (event: { readonly data: OptimalWorkerResponse }) => void,
          );
        }
      },
      removeEventListener(type, listener): void {
        if (type === 'message') {
          messageListeners.delete(
            listener as (event: { readonly data: OptimalWorkerResponse }) => void,
          );
        }
      },
      terminate(): void {
        messageListeners.clear();
      },
    });

    const adapter = new OptimalSolverAdapter({
      createWorker,
      capabilities: {
        supported: true,
        crossOriginIsolated: true,
        sharedArrayBufferAvailable: true,
        defaultTier: 'cube48opt1',
        hardwareConcurrency: 8,
      },
      defaultTier: 'cube48opt1',
    });
    const orchestrator = new SolverOrchestrator({
      optimalAdapter: adapter,
      capabilities: {
        supported: true,
        crossOriginIsolated: true,
        sharedArrayBufferAvailable: true,
        defaultTier: 'cube48opt1',
        hardwareConcurrency: 8,
      },
    });

    // 1. Cache cube48opt1
    await orchestrator.solve('optimal', facelets, { wasmTier: 'cube48opt1' });
    expect(orchestrator.isOptimalTableCached()).toBe(true);

    // 2. Same-tier cancel preserves cached state
    const sameTierController = new AbortController();
    const sameTierPromise = orchestrator.solve('optimal', facelets, {
      wasmTier: 'cube48opt1',
      signal: sameTierController.signal,
    });
    sameTierController.abort();
    await expect(sameTierPromise).rejects.toThrow();
    expect(orchestrator.isOptimalTableCached()).toBe(true);

    // 3. Switch to cube48opt3 and cancel before any worker progress message arrives
    holdInitForTier = 'cube48opt3';
    const opt3Controller = new AbortController();
    const opt3Promise = orchestrator.solve('optimal', facelets, {
      wasmTier: 'cube48opt3',
      signal: opt3Controller.signal,
    });
    expect(orchestrator.isOptimalTableCached()).toBe(false);
    expect(orchestrator.getOptimalTableCacheState()).toBeNull();
    opt3Controller.abort();
    await expect(opt3Promise).rejects.toThrow();
    expect(orchestrator.isOptimalTableCached()).toBe(false);
    expect(orchestrator.getOptimalTableCacheState()).toBeNull();

    orchestrator.dispose();
  });

  it('keeps non-empty searching messages across multi-depth stdout flushes, deduplicates bare lines, and handles depth 20', async () => {
    const facelets = toFacelets(applyMoves(createSolvedCube(), parseMoves("R U R' U'")));
    const emitStdoutString = (
      stdout: ((ch: number | null) => void) | undefined,
      text: string,
    ): void => {
      if (stdout === undefined) {
        throw new Error('Expected optimal worker to supply Module.stdout');
      }
      const bytes = new TextEncoder().encode(text);
      for (const byte of bytes) {
        stdout(byte);
      }
    };

    const factory: Cube48OptModuleFactory = (options) => {
      const heap = new Uint8Array(128);
      const stdout = options?.stdout;
      const mod: Cube48OptModule = {
        get HEAPU8(): Uint8Array {
          return heap;
        },
        _get_mem_ptr: () => 0,
        get_table_name: () => 'h48prun01.dat',
        get_table_size: () => 64,
        init(mode: number): number {
          if (mode === 1) {
            heap.set(new Uint8Array(64).fill(3), 0);
            emitStdoutString(
              stdout,
              'Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok\n',
            );
          }
          return 0;
        },
        solve_scramble(scramble: string): string {
          emitStdoutString(stdout, '\rsearching depth 17...\r');
          // Duplicate bare line without node(s) should be ignored completely.
          emitStdoutString(stdout, 'searching depth 17...\n');
          emitStdoutString(
            stdout,
            '\rsearching depth 17...1000/10 node(s), tt=100.0 ms\n',
          );
          emitStdoutString(stdout, '\rsearching depth 18...\r');
          emitStdoutString(
            stdout,
            'searching depth 18...2500/20 node(s), tt=250.0 ms\n',
          );
          emitStdoutString(
            stdout,
            'searching depth 19...5000/30 node(s), tt=500.0 ms\n',
          );
          emitStdoutString(
            stdout,
            'searching depth 20...9000/40 node(s), tt=900.0 ms\n',
          );
          const solutionStr = formatMoves(invertMoves(parseMoves(scramble)));
          emitStdoutString(stdout, `Solution found!: ${solutionStr}\n`);
          return solutionStr;
        },
      };
      return Promise.resolve(mod);
    };

    const posted: OptimalWorkerResponse[] = [];
    const handler = createOptimalWorkerHandler(
      (msg) => {
        posted.push(msg);
      },
      {
        loadModuleFactory: () => Promise.resolve(factory),
        tableCache: createIndexedDbTableCache({ indexedDB: null }),
        getOrigin: () => 'https://turn20.local',
        hardwareConcurrency: 4,
      },
    );

    await handler({
      type: 'solve',
      requestId: 1,
      facelets,
      tier: 'cube48opt1',
    });

    const searchingEvents = posted.filter(
      (m): m is Extract<OptimalWorkerResponse, { readonly type: 'progress' }> =>
        m.type === 'progress' && m.progress.phase === 'searching',
    );
    expect(searchingEvents.length).toBeGreaterThanOrEqual(5);
    for (const evt of searchingEvents) {
      expect(typeof evt.progress.message).toBe('string');
      expect((evt.progress.message ?? '').trim().length).toBeGreaterThan(0);
    }

    // Bare duplicate "searching depth 17..." must not emit a second Exploring depth 17 event.
    const bareDepth17Events = searchingEvents.filter(
      (evt) => evt.progress.message === 'Exploring depth 17…',
    );
    expect(bareDepth17Events).toHaveLength(1);

    // Completed depths < 20 preserve "exploring depth D+1…" continuity; depth 20 ends cleanly.
    expect(
      searchingEvents.find((evt) => evt.progress.currentDepth === 17 && evt.progress.nodesExplored === 1000)
        ?.progress.message,
    ).toBe('Completed depth 17 · exploring depth 18…');
    expect(
      searchingEvents.find((evt) => evt.progress.currentDepth === 18 && evt.progress.nodesExplored === 3500)
        ?.progress.message,
    ).toBe('Completed depth 18 · exploring depth 19…');
    expect(
      searchingEvents.find((evt) => evt.progress.currentDepth === 20 && evt.progress.nodesExplored === 17500)
        ?.progress.message,
    ).toBe('Completed depth 20…');
  });

  it('omits cachedInIndexedDb on pre-probe initializing message and keeps adapter cache state null until worker reports', async () => {
    const facelets = toFacelets(applyMoves(createSolvedCube(), parseMoves("R U R' U'")));
    const expectedTable = new Uint8Array(64).fill(11);
    const idb = createFakeIdbHarness();
    const cache = createIndexedDbTableCache({ indexedDB: idb.indexedDB, chunkBytes: 32 });
    const seedOk = await cache.persistFrom('h48prun01.dat', expectedTable, 0, 64);
    expect(seedOk).toBe(true);

    let hasResolved = false;
    const observedBeforeProbe: (boolean | undefined)[] = [];
    const trackedCache: TableCache = {
      async has(tableName, expectedByteLength) {
        const res = await cache.has(tableName, expectedByteLength);
        hasResolved = true;
        return res;
      },
      restoreInto: (tableName, expectedByteLength, target, byteOffset) =>
        cache.restoreInto(tableName, expectedByteLength, target, byteOffset),
      persistFrom: (tableName, source, byteOffset, byteLength) =>
        cache.persistFrom(tableName, source, byteOffset, byteLength),
      delete: (tableName, byteLength) => cache.delete(tableName, byteLength),
    };

    const factory: Cube48OptModuleFactory = (options) => {
      const heap = new Uint8Array(128);
      const stdout = options?.stdout;
      const emitLine = (text: string): void => {
        if (stdout === undefined) {
          return;
        }
        for (const byte of new TextEncoder().encode(text)) {
          stdout(byte);
        }
      };
      return Promise.resolve({
        get HEAPU8(): Uint8Array {
          return heap;
        },
        _get_mem_ptr: () => 0,
        get_table_name: () => 'h48prun01.dat',
        get_table_size: () => 64,
        init(mode: number): number {
          if (mode === 0) {
            emitLine('Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok\n');
          }
          return 0;
        },
        solve_scramble(scramble: string): string {
          const solutionStr = formatMoves(invertMoves(parseMoves(scramble)));
          emitLine(`Solution found!: ${solutionStr}\n`);
          return solutionStr;
        },
      });
    };

    const posted: OptimalWorkerResponse[] = [];
    const handler = createOptimalWorkerHandler(
      (msg) => {
        if (!hasResolved && msg.type === 'progress') {
          observedBeforeProbe.push(msg.cachedInIndexedDb);
        }
        posted.push(msg);
      },
      {
        loadModuleFactory: () => Promise.resolve(factory),
        tableCache: trackedCache,
        getOrigin: () => 'https://turn20.local',
        hardwareConcurrency: 4,
      },
    );

    await handler({
      type: 'solve',
      requestId: 1,
      facelets,
      tier: 'cube48opt1',
    });

    expect(observedBeforeProbe).toEqual([undefined]);
    const readyMsg = posted.find(
      (m): m is Extract<OptimalWorkerResponse, { readonly type: 'ready' }> =>
        m.type === 'ready',
    );
    expect(readyMsg).toBeUndefined(); // solve path goes straight to progress(done) + result
    const resultMsg = posted.find(
      (m): m is Extract<OptimalWorkerResponse, { readonly type: 'result' }> =>
        m.type === 'result',
    );
    expect(resultMsg?.cachedInIndexedDb).toBe(true);

    // Verify adapter & orchestrator report null until worker sends an explicit boolean.
    const workers: MockOptimalWorker[] = [];
    const adapter = new OptimalSolverAdapter({
      capabilities: makeSupportedCaps({ defaultTier: 'cube48opt1' }),
      createWorker: () => {
        const w = new MockOptimalWorker((req, selfWorker) => {
          if (req.type === 'init') {
            queueMicrotask(() => {
              selfWorker.emitMessage({
                type: 'progress',
                requestId: req.requestId,
                progress: {
                  phase: 'initializing',
                  currentDepth: 0,
                  nodesExplored: 0,
                  elapsedMs: 0,
                },
              });
            });
          }
        });
        workers.push(w);
        return w;
      },
    });
    const orchestrator = new SolverOrchestrator({
      optimalAdapter: adapter,
      capabilities: makeSupportedCaps({ defaultTier: 'cube48opt1' }),
    });

    expect(adapter.getTableCacheState()).toBeNull();
    expect(orchestrator.getOptimalTableCacheState()).toBeNull();

    const initPromise = orchestrator.init('optimal');
    await flushMicrotasks(6);
    expect(adapter.getTableCacheState()).toBeNull();
    expect(orchestrator.getOptimalTableCacheState()).toBeNull();
    expect(orchestrator.isOptimalTableCached()).toBe(false);

    workers[0]?.emitMessage({
      type: 'ready',
      requestId: 1,
      tier: 'cube48opt1',
      cachedInIndexedDb: true,
      initTimeMs: 4,
    });
    await initPromise;
    expect(adapter.getTableCacheState()).toBe(true);
    expect(adapter.getTableCacheState('cube48opt1')).toBe(true);
    expect(adapter.getTableCacheState('cube48opt3')).toBeNull();
    expect(orchestrator.getOptimalTableCacheState()).toBe(true);
    expect(orchestrator.getOptimalTableCacheState('cube48opt1')).toBe(true);
    expect(orchestrator.getOptimalTableCacheState('cube48opt3')).toBeNull();
    expect(orchestrator.isOptimalTableCached()).toBe(true);

    orchestrator.dispose();
  });
});
