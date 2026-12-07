import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { authorizeRoles } from '../role.middleware.ts';
import { mockReq, runMiddleware } from '../../../tests/helpers/express-mocks.ts';

describe('authorizeRoles', () => {
  const guard = authorizeRoles('administrador', 'soporte');

  it('sin usuario autenticado responde 401 AUTHENTICATION_REQUIRED', async () => {
    const run = await runMiddleware(guard, mockReq());
    assert.equal(run.res.statusCode, 401);
    assert.equal(run.res.body.error, 'AUTHENTICATION_REQUIRED');
    assert.equal(run.nextCalled, false);
  });

  it('un rol no permitido recibe 403 INSUFFICIENT_PERMISSIONS', async () => {
    const run = await runMiddleware(
      guard,
      mockReq({ user: { id: '1', role: 'cliente', sessionId: 's' } }),
    );
    assert.equal(run.res.statusCode, 403);
    assert.equal(run.res.body.error, 'INSUFFICIENT_PERMISSIONS');
    assert.equal(run.nextCalled, false);
  });

  for (const role of ['administrador', 'soporte']) {
    it(`el rol «${role}» pasa`, async () => {
      const run = await runMiddleware(guard, mockReq({ user: { id: '1', role, sessionId: 's' } }));
      assert.equal(run.nextCalled, true);
      assert.equal(run.res.statusCode, 200);
    });
  }

  it('compara el rol exacto: «Administrador» o «administrador » no pasan', async () => {
    for (const role of ['Administrador', 'administrador ', 'ADMINISTRADOR']) {
      const run = await runMiddleware(guard, mockReq({ user: { id: '1', role, sessionId: 's' } }));
      assert.equal(run.res.statusCode, 403, `«${role}» no debería pasar`);
    }
  });

  it('sin roles permitidos nadie pasa', async () => {
    const run = await runMiddleware(
      authorizeRoles(),
      mockReq({ user: { id: '1', role: 'administrador', sessionId: 's' } }),
    );
    assert.equal(run.res.statusCode, 403);
  });
});
