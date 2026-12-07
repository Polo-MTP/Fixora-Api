import { mock } from 'node:test';
import { getTableName, Param, SQL } from 'drizzle-orm';

import { db } from '../../src/config/database.ts';

/**
 * Base de datos simulada para pruebas sin PostgreSQL.
 *
 * Sustituye los métodos `select/insert/update/delete/transaction` del `db` real de la API por
 * una cadena (`.from().where().limit()...`) que, al esperarse, llama a un `handler` con lo que la
 * consulta pidió: operación, tabla, columnas, parámetros del WHERE, valores del INSERT/SET.
 * El `handler` decide qué filas devuelve. Así se ejecuta el código real de servicios, middlewares
 * y controladores; lo único simulado es la salida del motor SQL.
 */

export type DbKind = 'select' | 'insert' | 'update' | 'delete';

export interface DbOperation {
  kind: DbKind;
  /** Nombre de la tabla (users, sessions, roles...). */
  table: string;
  /** Alias de las columnas pedidas en un select. */
  fields: string[];
  /** Parámetros del WHERE, en el orden en que aparecen. */
  params: unknown[];
  /** Valores de un INSERT. */
  values?: Record<string, unknown> | Record<string, unknown>[];
  /** Cambios de un UPDATE. */
  set?: Record<string, unknown>;
  /** Si la consulta pidió `.returning()`. */
  returning: boolean;
}

export type DbHandler = (op: DbOperation) => unknown[] | undefined | Promise<unknown[] | undefined>;

/** Recorre un SQL de drizzle y junta los valores enlazados (`eq(col, valor)` → valor). */
export function collectParams(node: unknown, out: unknown[] = []): unknown[] {
  if (node instanceof Param) {
    out.push(node.value);
  } else if (node instanceof SQL) {
    for (const chunk of node.queryChunks) collectParams(chunk, out);
  } else if (Array.isArray(node)) {
    for (const item of node) collectParams(item, out);
  }
  return out;
}

export interface FakeDb {
  /** Todas las operaciones recibidas, en orden. */
  readonly operations: DbOperation[];
  /** Cambia el manejador sin reinstalar. */
  setHandler(handler: DbHandler): void;
  /** Cuenta las operaciones de una clase sobre una tabla. */
  count(kind: DbKind, table: string): number;
  restore(): void;
}

export function installFakeDb(initial: DbHandler = () => []): FakeDb {
  let handler = initial;
  const operations: DbOperation[] = [];

  const makeChain = (op: DbOperation): unknown => {
    const run = async () => {
      operations.push(op);
      const rows = await handler(op);
      return rows ?? [];
    };

    const chain: unknown = new Proxy(function () {}, {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
            run().then(resolve, reject);
        }
        if (prop === 'from') {
          return (table: never) => {
            op.table = getTableName(table);
            return chain;
          };
        }
        if (prop === 'where') {
          return (condition: unknown) => {
            op.params.push(...collectParams(condition));
            return chain;
          };
        }
        if (prop === 'values') {
          return (values: DbOperation['values']) => {
            op.values = values;
            return chain;
          };
        }
        if (prop === 'set') {
          return (values: Record<string, unknown>) => {
            op.set = values;
            return chain;
          };
        }
        if (prop === 'returning') {
          return () => {
            op.returning = true;
            return chain;
          };
        }
        // innerJoin, leftJoin, limit, offset, orderBy, groupBy, onConflictDoNothing...
        return () => chain;
      },
    });
    return chain;
  };

  const start =
    (kind: DbKind) =>
    (arg?: unknown): unknown => {
      const isSelect = kind === 'select';
      return makeChain({
        kind,
        table: isSelect ? '' : getTableName(arg as never),
        fields: isSelect && arg && typeof arg === 'object' ? Object.keys(arg) : [],
        params: [],
        returning: false,
      });
    };

  const fake: Record<string, unknown> = {};
  const mocks = [
    mock.method(db as never, 'select', start('select') as never),
    mock.method(db as never, 'insert', start('insert') as never),
    mock.method(db as never, 'update', start('update') as never),
    mock.method(db as never, 'delete', start('delete') as never),
    mock.method(db as never, 'transaction', (async (callback: (tx: unknown) => unknown) =>
      callback(db)) as never),
  ];
  void fake;

  return {
    operations,
    setHandler(next) {
      handler = next;
    },
    count(kind, table) {
      return operations.filter((op) => op.kind === kind && op.table === table).length;
    },
    restore() {
      for (const m of mocks) m.mock.restore();
    },
  };
}
