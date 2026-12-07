import { mock } from 'node:test';

import { redis } from '../../src/config/redis.ts';

export interface FakeRedis {
  readonly store: Map<string, string>;
  /** Simula que Redis dejó de responder (isReady = false). */
  setReady(ready: boolean): void;
  /** Borra una llave como si hubiera vencido su TTL. */
  expire(key: string): void;
  keysMatching(fragment: string): string[];
  restore(): void;
}

/** Redis en memoria con los comandos que usa la recuperación de contraseña. */
export function installFakeRedis(): FakeRedis {
  const store = new Map<string, string>();
  let ready = true;

  Object.defineProperty(redis, 'isReady', { get: () => ready, configurable: true });

  const asArray = (keys: string | string[]) => (Array.isArray(keys) ? keys : [keys]);

  const mocks = [
    mock.method(redis as never, 'set', (async (
      key: string,
      value: string,
      options?: { NX?: boolean },
    ) => {
      if (options?.NX && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }) as never),
    mock.method(redis as never, 'get', (async (key: string) => store.get(key) ?? null) as never),
    mock.method(redis as never, 'del', (async (keys: string | string[]) => {
      let removed = 0;
      for (const key of asArray(keys)) if (store.delete(key)) removed += 1;
      return removed;
    }) as never),
    mock.method(redis as never, 'incr', (async (key: string) => {
      const next = Number(store.get(key) ?? '0') + 1;
      store.set(key, String(next));
      return next;
    }) as never),
    mock.method(redis as never, 'expire', (async () => 1) as never),
    // Liberar el bloqueo: borrar solo si el valor coincide con el token de quien lo tomó.
    mock.method(redis as never, 'eval', (async (
      _script: string,
      options: { keys: string[]; arguments: string[] },
    ) => {
      const [key] = options.keys;
      if (key !== undefined && store.get(key) === options.arguments[0]) {
        store.delete(key);
        return 1;
      }
      return 0;
    }) as never),
  ];

  return {
    store,
    setReady(value) {
      ready = value;
    },
    expire(key) {
      store.delete(key);
    },
    keysMatching(fragment) {
      return [...store.keys()].filter((key) => key.includes(fragment));
    },
    restore() {
      for (const m of mocks) m.mock.restore();
      delete (redis as unknown as Record<string, unknown>).isReady;
    },
  };
}
