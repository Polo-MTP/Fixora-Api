import '../../../tests/helpers/test-env.ts';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

import { errorHandler, notFoundHandler } from '../error.middleware.ts';
import { AuthError } from '../../services/auth.service.ts';
import { AppError, ConflictError } from '../../errors/app-error.ts';
import { mockReq, mockRes } from '../../../tests/helpers/express-mocks.ts';

function handle(error: unknown) {
  const res = mockRes();
  errorHandler(error, mockReq(), res as unknown as Response, (() => {}) as NextFunction);
  return res;
}

describe('errorHandler', () => {
  beforeEach(() => {
    // Los errores inesperados se escriben en consola; se silencia para no ensuciar el reporte.
    mock.method(console, 'error', () => {});
  });
  afterEach(() => mock.restoreAll());

  it('AuthError → su estado y código', () => {
    const res = handle(new AuthError(423, 'ACCOUNT_TEMPORARILY_LOCKED', 'bloqueada'));
    assert.equal(res.statusCode, 423);
    assert.deepEqual(res.body, { error: 'ACCOUNT_TEMPORARILY_LOCKED', message: 'bloqueada' });
  });

  it('ZodError → 400 VALIDATION_ERROR con el detalle por campo', () => {
    const schema = z.object({ email: z.string().email(), age: z.number().min(18) });
    const result = schema.safeParse({ email: 'no-es-correo', age: 3 });
    assert.equal(result.success, false);
    const res = handle(result.error);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'VALIDATION_ERROR');
    const fields = res.body.details.map((d: { field: string }) => d.field).sort();
    assert.deepEqual(fields, ['age', 'email']);
  });

  it('AppError → su estado, código y mensaje', () => {
    const res = handle(new ConflictError('ya existe', 'DUPLICADO'));
    assert.equal(res.statusCode, 409);
    assert.deepEqual(res.body, { error: 'DUPLICADO', message: 'ya existe' });
  });

  it('AppError con details los incluye', () => {
    const error = Object.assign(new AppError('mal', 422, 'INVALIDO'), { details: [{ f: 1 }] });
    const res = handle(error);
    assert.deepEqual(res.body.details, [{ f: 1 }]);
  });

  it('JSON mal formado → 400 INVALID_JSON (error del cliente, no del servidor)', () => {
    const res = handle(
      Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed' }),
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, 'INVALID_JSON');
  });

  it('cuerpo demasiado grande → 413 PAYLOAD_TOO_LARGE', () => {
    const res = handle(Object.assign(new Error('too large'), { type: 'entity.too.large' }));
    assert.equal(res.statusCode, 413);
    assert.equal(res.body.error, 'PAYLOAD_TOO_LARGE');
  });

  it('error inesperado → 500 genérico, sin mensaje interno ni traza', () => {
    const res = handle(new Error('password=SuperSecreta en la consulta SQL'));
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, 'INTERNAL_SERVER_ERROR');
    assert.equal(res.body.message, 'Ocurrió un error interno.');
    assert.equal(res.body.stack, undefined);
    assert.ok(!JSON.stringify(res.body).includes('SuperSecreta'));
  });

  it('un valor que no es Error también produce 500 genérico', () => {
    const res = handle('cadena suelta');
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, 'INTERNAL_SERVER_ERROR');
  });
});

describe('notFoundHandler', () => {
  it('crea un AppError 404 ROUTE_NOT_FOUND con método y ruta', () => {
    let received: unknown;
    notFoundHandler(
      mockReq({ method: 'POST', originalUrl: '/api/no-existe' }) as Request,
      mockRes() as unknown as Response,
      (error?: unknown) => {
        received = error;
      },
    );
    assert.ok(received instanceof AppError);
    assert.equal((received as AppError).statusCode, 404);
    assert.equal((received as AppError).code, 'ROUTE_NOT_FOUND');
    assert.match((received as AppError).message, /POST \/api\/no-existe/);
  });
});
