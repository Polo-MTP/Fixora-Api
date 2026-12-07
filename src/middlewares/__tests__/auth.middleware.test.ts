import '../../../tests/helpers/test-env.ts';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

import { authenticateToken } from '../auth.middleware.ts';
import { AuthWorld, type WorldUser } from '../../../tests/helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../../../tests/helpers/fake-db.ts';
import { mockReq, runMiddleware } from '../../../tests/helpers/express-mocks.ts';
import { signAccessToken, unsignedToken } from '../../../tests/helpers/tokens.ts';

/**
 * Middleware authenticateToken: valida el JWT (firma, expiración, emisor, audiencia, estructura)
 * y después la sesión y la cuenta en la base de datos.
 */
describe('authenticateToken', () => {
  let world: AuthWorld;
  let fake: FakeDb;
  let user: WorldUser;
  let sid: string;

  const call = (headers: Record<string, string>, extra: Record<string, unknown> = {}) =>
    runMiddleware(authenticateToken, mockReq({ headers, ...extra }));

  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  beforeEach(async () => {
    world = new AuthWorld();
    fake = installFakeDb(world.handler);
    user = await world.addUser({ role: 'cliente' });
    sid = world.seedSession(user).id;
  });

  afterEach(() => fake.restore());

  const goodToken = (options = {}) =>
    signAccessToken({ sub: user.UniqueID.toString(), role: 'cliente', sid, ...options });

  describe('encabezado Authorization', () => {
    it('sin encabezado responde 401 TOKEN_REQUIRED y no consulta la base de datos', async () => {
      const run = await call({});
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'TOKEN_REQUIRED');
      assert.equal(run.nextCalled, false);
      assert.equal(fake.operations.length, 0);
    });

    it('un esquema distinto de Bearer se rechaza', async () => {
      const run = await call({ authorization: `Basic ${goodToken()}` });
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'TOKEN_REQUIRED');
    });

    it('«Bearer » sin token se rechaza', async () => {
      const run = await call({ authorization: 'Bearer    ' });
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'TOKEN_REQUIRED');
    });
  });

  describe('validación del JWT', () => {
    const invalid = async (token: string) => {
      const run = await call(bearer(token));
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'INVALID_ACCESS_TOKEN');
      assert.equal(run.nextCalled, false);
      assert.equal(fake.operations.length, 0, 'no debe consultar la base con un token inválido');
    };

    it('texto que no es un JWT', () => invalid('esto-no-es-un-jwt'));
    it('firmado con otro secreto', () => invalid(goodToken({ secret: 'otro-secreto-'.repeat(4) })));
    it('vencido', () => invalid(goodToken({ expiresIn: -60 })));
    it('emisor distinto', () => invalid(goodToken({ issuer: 'otro-emisor' })));
    it('audiencia distinta', () => invalid(goodToken({ audience: 'otra-audiencia' })));
    it('token de renovación usado como token de acceso', () =>
      invalid(goodToken({ type: 'refresh' })));
    it('alcance desconocido', () => invalid(goodToken({ scope: 'superadmin' })));
    it('sin sub', () => invalid(goodToken({ sub: undefined, extra: { sub: 123 } })));
    it('algoritmo «none» (sin firma)', () =>
      invalid(unsignedToken({ sub: '1', role: 'administrador', sid, type: 'access' })));
    it('firma alterada', async () => {
      const token = goodToken();
      const [h, p, s] = token.split('.');
      const tampered = `${h}.${p}.${s!.slice(0, -2)}${s!.endsWith('A') ? 'B' : 'A'}x`;
      await invalid(tampered);
    });
    it('payload alterado (rol elevado) con la firma original', async () => {
      const [h, p, s] = goodToken().split('.');
      const payload = JSON.parse(Buffer.from(p!, 'base64url').toString());
      payload.role = 'administrador';
      const forged = `${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${s}`;
      await invalid(forged);
    });
    it('HS512 firmado con el secreto correcto también se rechaza si el emisor no coincide', () =>
      invalid(
        jwt.sign(
          { sub: '1', role: 'cliente', sid, type: 'access' },
          process.env.JWT_ACCESS_SECRET!,
          { algorithm: 'HS512' },
        ),
      ));
  });

  describe('sesión y cuenta en la base de datos', () => {
    it('acepta un token válido, deja req.user y llama a next()', async () => {
      const run = await call(bearer(goodToken()));
      assert.equal(run.nextCalled, true);
      assert.equal(run.nextError, undefined);
      assert.deepEqual(run.req.user, {
        id: user.UniqueID.toString(),
        role: 'cliente',
        sessionId: sid,
      });
    });

    it('sesión inexistente → 401 INVALID_SESSION', async () => {
      const run = await call(bearer(goodToken({ sid: 'no-existe' })));
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'INVALID_SESSION');
    });

    it('sesión revocada (cierre de sesión) → 401 INVALID_SESSION', async () => {
      world.sessions.find((s) => s.id === sid)!.revoked = true;
      const run = await call(bearer(goodToken()));
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'INVALID_SESSION');
    });

    it('sesión vencida → 401 INVALID_SESSION', async () => {
      world.sessions.find((s) => s.id === sid)!.expires_at = new Date(Date.now() - 1000);
      const run = await call(bearer(goodToken()));
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'INVALID_SESSION');
    });

    it('el token apunta a la sesión de otro usuario → 401 INVALID_SESSION', async () => {
      const run = await call(bearer(goodToken({ sub: '999' })));
      assert.equal(run.res.statusCode, 401);
      assert.equal(run.res.body.error, 'INVALID_SESSION');
    });

    it('el rol de la base de datos prevalece sobre el del token', async () => {
      user.role_name = 'soporte';
      const run = await call(bearer(goodToken({ role: 'administrador' })));
      assert.equal(run.nextCalled, true);
      assert.equal(run.req.user?.role, 'soporte');
    });

    for (const state of ['bloqueada', 'suspendido', 'inactivo', 'por_verificar', 'por_aprobar']) {
      it(`cuenta «${state}» → 403 ACCOUNT_NOT_ACTIVE aunque el token sea válido`, async () => {
        user.state = state;
        const run = await call(bearer(goodToken()));
        assert.equal(run.res.statusCode, 403);
        assert.equal(run.res.body.error, 'ACCOUNT_NOT_ACTIVE');
        assert.equal(run.nextCalled, false);
      });
    }

    it('rol desactivado → 403 ACCOUNT_NOT_ACTIVE', async () => {
      user.role_active = false;
      const run = await call(bearer(goodToken()));
      assert.equal(run.res.statusCode, 403);
      assert.equal(run.res.body.error, 'ACCOUNT_NOT_ACTIVE');
    });

    it('«ACTIVA» en mayúsculas también es una cuenta habilitada', async () => {
      user.state = 'ACTIVA';
      const run = await call(bearer(goodToken()));
      assert.equal(run.nextCalled, true);
    });

    it('si la base de datos falla, el error pasa a next(error) y no se filtra en la respuesta', async () => {
      fake.setHandler(() => {
        throw new Error('conexión caída');
      });
      const run = await call(bearer(goodToken()));
      assert.equal(run.nextCalled, true);
      assert.match(String((run.nextError as Error).message), /conexión caída/);
      assert.equal(run.res.body, undefined);
    });
  });

  describe('proveedor en revisión (alcance supplier_application)', () => {
    beforeEach(() => {
      user.role_name = 'proveedor';
      user.state = 'por_aprobar';
    });

    const scoped = () => goodToken({ role: 'proveedor', scope: 'supplier_application' });

    it('puede consultar su propia solicitud', async () => {
      const run = await call(bearer(scoped()), {
        method: 'GET',
        originalUrl: '/api/supplier-applications/me?x=1',
      });
      assert.equal(run.nextCalled, true);
      assert.equal(run.req.user?.accessScope, 'supplier_application');
    });

    it('puede reemplazar un documento observado', async () => {
      const run = await call(bearer(scoped()), {
        method: 'PUT',
        originalUrl: '/api/supplier-applications/me/documents/12',
      });
      assert.equal(run.nextCalled, true);
    });

    for (const [method, url] of [
      ['GET', '/api/me'],
      ['GET', '/api/branches/mine'],
      ['POST', '/api/supplier-applications/me'],
      ['DELETE', '/api/supplier-applications/me/documents/12'],
      ['PUT', '/api/supplier-applications/me/documents/12/otro'],
      ['GET', '/api/supplier-applications/me/otra'],
    ] as const) {
      it(`no puede usar ${method} ${url}`, async () => {
        const run = await call(bearer(scoped()), { method, originalUrl: url });
        assert.equal(run.res.statusCode, 403);
        assert.equal(run.res.body.error, 'ACCOUNT_NOT_ACTIVE');
      });
    }

    it('sin el alcance en el token, una cuenta por_aprobar no entra ni a su solicitud', async () => {
      const run = await call(bearer(goodToken({ role: 'proveedor' })), {
        method: 'GET',
        originalUrl: '/api/supplier-applications/me',
      });
      assert.equal(run.res.statusCode, 403);
    });

    it('el alcance solo sirve para proveedores: un cliente por_aprobar con alcance es rechazado', async () => {
      user.role_name = 'cliente';
      const run = await call(bearer(scoped()), {
        method: 'GET',
        originalUrl: '/api/supplier-applications/me',
      });
      assert.equal(run.res.statusCode, 403);
    });
  });
});
