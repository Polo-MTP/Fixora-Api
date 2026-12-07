import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../app-error.ts';

describe('Errores de la API', () => {
  it('AppError usa 400 BAD_REQUEST por defecto y es operacional', () => {
    const error = new AppError('algo salió mal');
    assert.equal(error.message, 'algo salió mal');
    assert.equal(error.statusCode, 400);
    assert.equal(error.code, 'BAD_REQUEST');
    assert.equal(error.isOperational, true);
    assert.ok(error instanceof Error);
  });

  it('AppError conserva estado, código y bandera operacional personalizados', () => {
    const error = new AppError('x', 418, 'TETERA', false);
    assert.deepEqual([error.statusCode, error.code, error.isOperational], [418, 'TETERA', false]);
  });

  const cases: Array<[string, new (message?: string, code?: string) => AppError, number, string]> =
    [
      ['NotFoundError', NotFoundError, 404, 'NOT_FOUND'],
      ['BadRequestError', BadRequestError, 400, 'BAD_REQUEST'],
      ['UnauthorizedError', UnauthorizedError, 401, 'UNAUTHORIZED'],
      ['ForbiddenError', ForbiddenError, 403, 'FORBIDDEN'],
      ['ConflictError', ConflictError, 409, 'CONFLICT'],
    ];

  for (const [name, Ctor, status, code] of cases) {
    it(`${name}: ${status} ${code}, hereda de AppError y se reconoce con instanceof`, () => {
      const error = new Ctor();
      assert.equal(error.statusCode, status);
      assert.equal(error.code, code);
      assert.ok(error instanceof Ctor);
      assert.ok(error instanceof AppError);
      assert.ok(error.message.length > 0);
    });

    it(`${name} acepta mensaje y código propios`, () => {
      const error = new Ctor('mensaje propio', 'CODIGO_PROPIO');
      assert.equal(error.message, 'mensaje propio');
      assert.equal(error.code, 'CODIGO_PROPIO');
    });
  }
});
