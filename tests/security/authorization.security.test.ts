import '../helpers/test-env.ts';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import YAML from 'yaml';

import { AuthWorld } from '../helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../helpers/fake-db.ts';
import { startTestServer, type TestServer } from '../helpers/http.ts';

/**
 * SEG · Autorización y protección de rutas (OWASP A01 Control de acceso roto).
 * El contrato docs/openapi.yaml declara qué operaciones exigen sesión; aquí se comprueba que la
 * API lo cumple operación por operación.
 */
interface Operation {
  method: string;
  path: string;
  secured: boolean;
}

function loadOperations(): Operation[] {
  const doc = YAML.parse(fs.readFileSync('docs/openapi.yaml', 'utf8'));
  const operations: Operation[] = [];
  for (const [path, item] of Object.entries<Record<string, any>>(doc.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      const op = item[method];
      if (!op) continue;
      const security = op.security ?? doc.security;
      const secured =
        Array.isArray(security) &&
        security.length > 0 &&
        !security.every((s) => Object.keys(s).length === 0);
      operations.push({ method: method.toUpperCase(), path, secured });
    }
  }
  return operations;
}

const concrete = (path: string) => path.replace(/\{[^}]+\}/g, '1');

describe('Seguridad · autorización y protección de rutas', () => {
  let server: TestServer;
  let world: AuthWorld;
  let fake: FakeDb;
  const operations = loadOperations();

  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await server.close();
  });
  beforeEach(() => {
    mock.method(console, 'log', () => {});
    mock.method(console, 'error', () => {});
    world = new AuthWorld();
    fake = installFakeDb(world.handler);
  });
  afterEach(() => {
    fake.restore();
    mock.restoreAll();
  });

  it('SEG-AUZ-01 el contrato documenta operaciones protegidas y públicas', () => {
    assert.ok(operations.filter((o) => o.secured).length > 50);
    assert.ok(operations.filter((o) => !o.secured).length > 5);
  });

  const secured = operations.filter((o) => o.secured && !o.path.startsWith('/api/dev'));
  for (const op of secured) {
    it(`SEG-AUZ-02 ${op.method} ${op.path} sin token → 401 (nunca llega al controlador ni a la base)`, async () => {
      const response = await server.request(op.method, concrete(op.path), {
        body: ['POST', 'PUT', 'PATCH'].includes(op.method) ? {} : undefined,
      });
      assert.equal(response.status, 401, `${op.method} ${op.path} respondió ${response.status}`);
      assert.equal(response.body?.error, 'TOKEN_REQUIRED');
      assert.equal(fake.operations.length, 0);
    });
  }

  it('SEG-AUZ-03 con un token falso, tampoco entra ninguna ruta protegida', async () => {
    const failures: string[] = [];
    for (const op of secured) {
      const response = await server.request(op.method, concrete(op.path), {
        token: 'token.falso.aqui',
        body: ['POST', 'PUT', 'PATCH'].includes(op.method) ? {} : undefined,
      });
      if (response.status !== 401) failures.push(`${op.method} ${op.path} → ${response.status}`);
    }
    assert.deepEqual(failures, []);
  });

  it('SEG-AUZ-04 las rutas públicas documentadas no exigen token (no responden TOKEN_REQUIRED)', async () => {
    const publicOps = operations.filter((o) => !o.secured && !o.path.startsWith('/api/dev'));
    for (const op of publicOps) {
      const response = await server.request(op.method, concrete(op.path), {
        body: ['POST', 'PUT', 'PATCH'].includes(op.method) ? {} : undefined,
      });
      assert.notEqual(response.body?.error, 'TOKEN_REQUIRED', `${op.method} ${op.path}`);
    }
  });

  describe('control de acceso por rol (escalada vertical)', () => {
    const adminOnly = [
      ['GET', '/api/users'],
      ['GET', '/api/admin/dashboard'],
      ['GET', '/api/admin/supplier-applications'],
      ['POST', '/api/categories'],
      ['PATCH', '/api/categories/1'],
      ['DELETE', '/api/categories/1'],
    ] as const;

    for (const role of ['cliente', 'proveedor', 'gerente', 'empleado', 'soporte']) {
      it(`SEG-AUZ-05 el rol «${role}» recibe 403 en las rutas exclusivas de administrador`, async () => {
        const user = await world.addUser({ role });
        const login = await server.post('/api/auth/login', {
          body: { email: user.email, password: user.password },
        });
        const token = login.body.tokens.accessToken;
        for (const [method, path] of adminOnly) {
          const response = await server.request(method, path, {
            token,
            body: method === 'GET' || method === 'DELETE' ? undefined : {},
          });
          assert.equal(response.status, 403, `${role} ${method} ${path} → ${response.status}`);
          assert.equal(response.body.error, 'INSUFFICIENT_PERMISSIONS');
        }
      });
    }

    it('SEG-AUZ-06 un cliente no puede entrar a rutas de proveedor ni de soporte', async () => {
      const user = await world.addUser({ role: 'cliente' });
      const { body } = await server.post('/api/auth/login', {
        body: { email: user.email, password: user.password },
      });
      for (const path of ['/api/income', '/api/agenda', '/api/support/inbox', '/api/stats']) {
        const response = await server.get(path, { token: body.tokens.accessToken });
        assert.equal(response.status, 403, path);
      }
    });

    it('SEG-AUZ-07 un proveedor no puede entrar a rutas de cliente', async () => {
      const user = await world.addUser({ role: 'proveedor' });
      const { body } = await server.post('/api/auth/login', {
        body: { email: user.email, password: user.password },
      });
      assert.equal(
        (await server.get('/api/me/services', { token: body.tokens.accessToken })).status,
        403,
      );
    });

    it('SEG-AUZ-08 crear personal (POST /api/admin/staff) revisa el rol en el controlador', async () => {
      for (const role of ['cliente', 'soporte', 'proveedor']) {
        const user = await world.addUser({ role });
        const { body } = await server.post('/api/auth/login', {
          body: { email: user.email, password: user.password },
        });
        const response = await server.post('/api/admin/staff', {
          token: body.tokens.accessToken,
          body: {},
        });
        assert.equal(response.status, 403, role);
      }
    });
  });

  describe('archivos', () => {
    it('SEG-AUZ-09 descargar sin firma, con firma falsa o vencida se rechaza', async () => {
      const future = String(Math.floor(Date.now() / 1000) + 600);
      const past = String(Math.floor(Date.now() / 1000) - 600);
      const urls = [
        '/api/files/download',
        `/api/files/download?key=documents/1/x.pdf&expires=${future}&signature=${'a'.repeat(64)}`,
        `/api/files/view?key=documents/1/x.pdf&expires=${past}&signature=${'a'.repeat(64)}`,
      ];
      for (const url of urls) {
        const response = await server.get(url);
        assert.ok([400, 401, 403].includes(response.status), `${url} → ${response.status}`);
      }
    });

    it('SEG-AUZ-10 un recorrido de directorios (../) en la llave no entrega archivos del servidor', async () => {
      const future = String(Math.floor(Date.now() / 1000) + 600);
      for (const key of ['../../.env', '..%2f..%2f.env', '/etc/passwd', 'documents/../../.env']) {
        const response = await server.get(
          `/api/files/download?key=${key}&expires=${future}&signature=${'b'.repeat(64)}`,
        );
        assert.ok(response.status >= 400 && response.status < 500, `${key} → ${response.status}`);
        assert.ok(!/DATABASE_URL|JWT_|root:/.test(response.text));
      }
    });
  });
});
