export const TABLE_CACHE_DB_NAME = 'turn20_cubeopt_tables_v1';
export const TABLE_CACHE_DB_VERSION = 1;
export const TABLE_CACHE_CHUNK_BYTES = 64 * 1024 * 1024;
export const TABLE_CACHE_META_STORE = 'meta';
export const TABLE_CACHE_CHUNKS_STORE = 'chunks';

export interface TableCacheMetadata {
  readonly key: string;
  readonly tableName: string;
  readonly byteLength: number;
  readonly chunkBytes: number;
  readonly chunkCount: number;
  readonly updatedAt: number;
}

export interface TableCacheOptions {
  readonly indexedDB?: IDBFactory | null;
  readonly dbName?: string;
  readonly chunkBytes?: number;
}

export interface TableCache {
  has(tableName: string, expectedByteLength: number): Promise<boolean>;
  restoreInto(
    tableName: string,
    expectedByteLength: number,
    target: Uint8Array,
    byteOffset?: number,
  ): Promise<boolean>;
  persistFrom(
    tableName: string,
    source: Uint8Array,
    byteOffset?: number,
    byteLength?: number,
  ): Promise<boolean>;
  delete(tableName: string, byteLength: number): Promise<void>;
}

export function makeTableCacheKey(tableName: string, byteLength: number): string {
  return `${tableName}:${String(byteLength)}`;
}

function makeChunkKey(cacheKey: string, chunkIndex: number): string {
  return `${cacheKey}#${String(chunkIndex)}`;
}

function resolveIdbFactory(options?: TableCacheOptions): IDBFactory | null {
  if (options !== undefined && 'indexedDB' in options) {
    return options.indexedDB ?? null;
  }
  return typeof indexedDB !== 'undefined' ? indexedDB : null;
}

function isTableCacheMetadata(
  value: unknown,
  expectedKey: string,
  expectedTableName: string,
  expectedByteLength: number,
): value is TableCacheMetadata {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record['key'] === expectedKey &&
    record['tableName'] === expectedTableName &&
    record['byteLength'] === expectedByteLength &&
    typeof record['chunkCount'] === 'number' &&
    Number.isInteger(record['chunkCount']) &&
    record['chunkCount'] >= 0 &&
    typeof record['chunkBytes'] === 'number' &&
    Number.isInteger(record['chunkBytes']) &&
    record['chunkBytes'] > 0
  );
}

function openCacheDatabase(
  factory: IDBFactory,
  dbName: string,
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(dbName, TABLE_CACHE_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TABLE_CACHE_META_STORE)) {
        db.createObjectStore(TABLE_CACHE_META_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(TABLE_CACHE_CHUNKS_STORE)) {
        db.createObjectStore(TABLE_CACHE_CHUNKS_STORE);
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(
        request.error ?? new Error(`Failed to open IndexedDB database "${dbName}"`),
      );
    };
  });
}

function runGetRequest(
  db: IDBDatabase,
  storeName: string,
  key: IDBValidKey,
): Promise<unknown> {
  return new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.get(key);
    let result: unknown = undefined;

    request.onsuccess = () => {
      result = request.result;
    };

    request.onerror = () => {
      reject(request.error ?? new Error(`IndexedDB get failed for "${storeName}"`));
    };

    tx.oncomplete = () => {
      resolve(result);
    };

    tx.onerror = () => {
      reject(tx.error ?? new Error(`IndexedDB read transaction failed for "${storeName}"`));
    };

    tx.onabort = () => {
      reject(tx.error ?? new Error(`IndexedDB read transaction aborted for "${storeName}"`));
    };
  });
}

function runPutRequest(
  db: IDBDatabase,
  storeName: string,
  value: unknown,
  key?: IDBValidKey,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = key !== undefined ? store.put(value, key) : store.put(value);
    let settled = false;

    const fail = (err: unknown): void => {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    request.onerror = () => {
      fail(request.error ?? new Error(`IndexedDB put failed for "${storeName}"`));
    };

    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    tx.onerror = () => {
      fail(tx.error ?? new Error(`IndexedDB write transaction failed for "${storeName}"`));
    };

    tx.onabort = () => {
      fail(tx.error ?? new Error(`IndexedDB write transaction aborted for "${storeName}"`));
    };
  });
}

function runDeleteRequest(
  db: IDBDatabase,
  storeName: string,
  key: IDBValidKey,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.delete(key);
    let settled = false;

    const fail = (err: unknown): void => {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    request.onerror = () => {
      fail(request.error ?? new Error(`IndexedDB delete failed for "${storeName}"`));
    };

    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    tx.onerror = () => {
      fail(tx.error ?? new Error(`IndexedDB delete transaction failed for "${storeName}"`));
    };

    tx.onabort = () => {
      fail(tx.error ?? new Error(`IndexedDB delete transaction aborted for "${storeName}"`));
    };
  });
}

async function safeDeleteRecord(
  db: IDBDatabase,
  storeName: string,
  key: IDBValidKey,
): Promise<void> {
  try {
    await runDeleteRequest(db, storeName, key);
  } catch {
    // Cleanup errors are intentionally non-fatal.
  }
}

export function createIndexedDbTableCache(
  options?: TableCacheOptions,
): TableCache {
  const dbName = options?.dbName ?? TABLE_CACHE_DB_NAME;
  const configuredChunkBytes = options?.chunkBytes ?? TABLE_CACHE_CHUNK_BYTES;
  const chunkBytes =
    Number.isInteger(configuredChunkBytes) && configuredChunkBytes > 0
      ? configuredChunkBytes
      : TABLE_CACHE_CHUNK_BYTES;

  return {
    async has(
      tableName: string,
      expectedByteLength: number,
    ): Promise<boolean> {
      const factory = resolveIdbFactory(options);
      if (factory === null) {
        return false;
      }

      if (!Number.isInteger(expectedByteLength) || expectedByteLength < 0) {
        return false;
      }

      const key = makeTableCacheKey(tableName, expectedByteLength);
      let db: IDBDatabase | null = null;
      try {
        db = await openCacheDatabase(factory, dbName);
        const rawMeta = await runGetRequest(db, TABLE_CACHE_META_STORE, key);
        if (
          !isTableCacheMetadata(rawMeta, key, tableName, expectedByteLength)
        ) {
          return false;
        }
        const expectedChunkCount =
          expectedByteLength === 0
            ? 0
            : Math.ceil(expectedByteLength / rawMeta.chunkBytes);
        return rawMeta.chunkCount === expectedChunkCount;
      } catch {
        return false;
      } finally {
        db?.close();
      }
    },

    async restoreInto(
      tableName: string,
      expectedByteLength: number,
      target: Uint8Array,
      byteOffset = 0,
    ): Promise<boolean> {
      const factory = resolveIdbFactory(options);
      if (factory === null) {
        return false;
      }

      if (
        !Number.isInteger(expectedByteLength) ||
        expectedByteLength < 0 ||
        !Number.isInteger(byteOffset) ||
        byteOffset < 0 ||
        byteOffset + expectedByteLength > target.byteLength
      ) {
        return false;
      }

      const key = makeTableCacheKey(tableName, expectedByteLength);
      let db: IDBDatabase | null = null;
      try {
        db = await openCacheDatabase(factory, dbName);
        const rawMeta = await runGetRequest(db, TABLE_CACHE_META_STORE, key);
        if (
          !isTableCacheMetadata(rawMeta, key, tableName, expectedByteLength)
        ) {
          return false;
        }

        let writePos = byteOffset;
        const endPos = byteOffset + expectedByteLength;
        for (let i = 0; i < rawMeta.chunkCount; i += 1) {
          const chunk = await runGetRequest(
            db,
            TABLE_CACHE_CHUNKS_STORE,
            makeChunkKey(key, i),
          );
          if (!(chunk instanceof Uint8Array)) {
            return false;
          }
          if (writePos + chunk.byteLength > endPos) {
            return false;
          }
          target.set(chunk, writePos);
          writePos += chunk.byteLength;
        }

        return writePos === endPos;
      } catch {
        return false;
      } finally {
        db?.close();
      }
    },

    async persistFrom(
      tableName: string,
      source: Uint8Array,
      byteOffset = 0,
      byteLength?: number,
    ): Promise<boolean> {
      const factory = resolveIdbFactory(options);
      if (factory === null) {
        return false;
      }

      const length = byteLength ?? source.byteLength - byteOffset;
      if (
        !Number.isInteger(byteOffset) ||
        byteOffset < 0 ||
        !Number.isInteger(length) ||
        length < 0 ||
        byteOffset + length > source.byteLength
      ) {
        return false;
      }

      const key = makeTableCacheKey(tableName, length);
      const chunkCount = length === 0 ? 0 : Math.ceil(length / chunkBytes);
      let db: IDBDatabase | null = null;
      let chunksWritten = 0;

      try {
        db = await openCacheDatabase(factory, dbName);
        await safeDeleteRecord(db, TABLE_CACHE_META_STORE, key);

        for (let i = 0; i < chunkCount; i += 1) {
          const start = byteOffset + i * chunkBytes;
          const remaining = byteOffset + length - start;
          const len = Math.min(chunkBytes, remaining);
          // Copy into a fresh non-shared ArrayBuffer so SharedArrayBuffer-backed
          // WASM HEAPU8 never triggers DataCloneError during structured clone.
          const copy = new Uint8Array(len);
          copy.set(source.subarray(start, start + len));
          await runPutRequest(
            db,
            TABLE_CACHE_CHUNKS_STORE,
            copy,
            makeChunkKey(key, i),
          );
          chunksWritten += 1;
        }

        const metadata: TableCacheMetadata = {
          key,
          tableName,
          byteLength: length,
          chunkBytes,
          chunkCount,
          updatedAt: Date.now(),
        };
        await runPutRequest(db, TABLE_CACHE_META_STORE, metadata);
        return true;
      } catch {
        if (db !== null) {
          await safeDeleteRecord(db, TABLE_CACHE_META_STORE, key);
          for (let i = 0; i < chunksWritten; i += 1) {
            await safeDeleteRecord(
              db,
              TABLE_CACHE_CHUNKS_STORE,
              makeChunkKey(key, i),
            );
          }
        }
        return false;
      } finally {
        db?.close();
      }
    },

    async delete(tableName: string, byteLength: number): Promise<void> {
      const factory = resolveIdbFactory(options);
      if (factory === null) {
        return;
      }

      const key = makeTableCacheKey(tableName, byteLength);
      let db: IDBDatabase | null = null;
      try {
        db = await openCacheDatabase(factory, dbName);
        const rawMeta = await runGetRequest(db, TABLE_CACHE_META_STORE, key);
        await safeDeleteRecord(db, TABLE_CACHE_META_STORE, key);
        if (
          isTableCacheMetadata(rawMeta, key, tableName, byteLength)
        ) {
          for (let i = 0; i < rawMeta.chunkCount; i += 1) {
            await safeDeleteRecord(
              db,
              TABLE_CACHE_CHUNKS_STORE,
              makeChunkKey(key, i),
            );
          }
        }
      } catch {
        // Non-fatal: cache deletion errors never break solving.
      } finally {
        db?.close();
      }
    },
  };
}
