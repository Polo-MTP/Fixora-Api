import '../helpers/test-env.ts';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { AuthWorld } from '../helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../helpers/fake-db.ts';
import { startTestServer, type TestServer } from '../helpers/http.ts';

/** SEG · CSRF, CORS y cabeceras de seguridad (OWASP A05 Configuración de seguridad incorrecta). */
describe('Seguridad · CSRF, CORS y cabeceras', () => {
  let server: TestServer;
  let world: AuthWorld;
  let fake: FakeDb;
  const ALLOWED = 'https://app.fixora.test';
  const EVIL = 'https://evil.example';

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

  describe('CSRF', () => {
    it('SEG-CSRF-01 la autenticación va en el encabezado Authorization: ninguna respuesta fija cookies', async () => {
      const user = await world.addUser();
      const responses = [
        await server.post('/api/auth/login', {
          body: { email: user.email, password: user.password },
        }),
        await server.post('/api/auth/login', { body: { email: user.email, password: 'mal' } }),
        await server.get('/api/categories'),
      ];
      for (const response of responses) assert.equal(response.headers.get('set-cookie'), null);
    });

    it('SEG-CSRF-02 una cookie por sí sola no autentica (no hay sesión por cookie)', async () => {
      const response = await server.get('/api/users', {
        headers: { Cookie: 'token=abc; session=abc; accessToken=abc' },
      });
      assert.equal(response.status, 401);
    });

    it('SEG-CSRF-03 un formulario de otro sitio (form-urlencoded / text/plain) no ejecuta acciones', async () => {
      const user = await world.addUser();
      for (const contentType of ['application/x-www-form-urlencoded', 'text/plain']) {
        const response = await server.post('/api/auth/login', {
          rawBody: `email=${encodeURIComponent(user.email)}&password=${encodeURIComponent(user.password)}`,
          headers: { 'Content-Type': contentType, Origin: EVIL },
        });
        assert.equal(response.status, 400, contentType);
      }
      assert.equal(world.sessions.length, 0);
    });

    it('SEG-CSRF-04 cerrar sesión o cambiar datos requiere el token en el encabezado', async () => {
      assert.equal((await server.post('/api/auth/logout', { body: {} })).status, 400);
      assert.equal(
        (
          await server.request('PATCH', '/api/me', {
            body: { name: 'x' },
            headers: { Origin: EVIL },
          })
        ).status,
        401,
      );
    });
  });

  describe('CORS', () => {
    it('SEG-CORS-01 un origen permitido recibe Access-Control-Allow-Origin con su propio valor', async () => {
      const response = await server.request('OPTIONS', '/api/auth/login', {
        headers: {
          Origin: ALLOWED,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization',
        },
      });
      assert.equal(response.headers.get('access-control-allow-origin'), ALLOWED);
    });

    it('SEG-CORS-02 un origen no permitido no recibe Access-Control-Allow-Origin', async () => {
      const preflight = await server.request('OPTIONS', '/api/auth/login', {
        headers: { Origin: EVIL, 'Access-Control-Request-Method': 'POST' },
      });
      assert.equal(preflight.headers.get('access-control-allow-origin'), null);
      const simple = await server.get('/api/categories', { headers: { Origin: EVIL } });
      assert.equal(simple.headers.get('access-control-allow-origin'), null);
    });

    it('SEG-CORS-03 nunca se permite «*» ni credenciales cuando hay lista de orígenes', async () => {
      const response = await server.get('/api/categories', { headers: { Origin: ALLOWED } });
      assert.notEqual(response.headers.get('access-control-allow-origin'), '*');
      assert.equal(response.headers.get('access-control-allow-credentials'), null);
    });

    it('SEG-CORS-04 un origen que solo se parece al permitido (sufijo/prefijo) se rechaza', async () => {
      for (const origin of [
        `${ALLOWED}.evil.example`,
        'https://evil-app.fixora.test',
        'http://app.fixora.test',
      ]) {
        const response = await server.get('/api/categories', { headers: { Origin: origin } });
        assert.equal(response.headers.get('access-control-allow-origin'), null, origin);
      }
    });
  });

  describe('cabeceras de seguridad', () => {
    const expected: Record<string, RegExp> = {
      'x-content-type-options': /^nosniff$/,
      'x-frame-options': /^DENY$/,
      'referrer-policy': /^no-referrer$/,
      'content-security-policy': /default-src 'none'/,
      'cross-origin-opener-policy': /^same-origin$/,
      'permissions-policy': /camera=\(\)/,
    };

    for (const [label, request] of [
      ['éxito', () => server.get('/health')],
      ['404', () => server.get('/api/no-existe')],
      ['401', () => server.get('/api/users')],
      ['400', () => server.post('/api/auth/login', { body: {} })],
    ] as const) {
      it(`SEG-HDR-01 las cabeceras de seguridad están presentes en respuestas ${label}`, async () => {
        const response = await request();
        for (const [name, pattern] of Object.entries(expected)) {
          assert.match(response.headers.get(name) ?? '', pattern, name);
        }
      });
    }

    it('SEG-HDR-02 no se anuncia la tecnología del servidor (X-Powered-By)', async () => {
      assert.equal((await server.get('/health')).headers.get('x-powered-by'), null);
    });
  });
});
