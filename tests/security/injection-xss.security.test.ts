import '../helpers/test-env.ts';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { AuthWorld } from '../helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../helpers/fake-db.ts';
import { installFakeRedis, type FakeRedis } from '../helpers/fake-redis.ts';
import { captureMail, type MailCapture } from '../helpers/mail.ts';
import { startTestServer, type TestServer } from '../helpers/http.ts';
import { escapeHtml, renderPasswordResetEmail } from '../../src/services/email.service.ts';

/** SEG · Inyecciones (SQL/NoSQL/prototipos) y XSS (OWASP A03 Inyección). */
const SQLI = [
  "' OR '1'='1",
  "admin@fixora.test' --",
  "'; DROP TABLE users; --",
  '1; SELECT pg_sleep(5)',
  "' UNION SELECT password_hash FROM users --",
];
const XSS = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  "javascript:alert('xss')",
];

describe('Seguridad · inyecciones y XSS', () => {
  let server: TestServer;
  let world: AuthWorld;
  let fake: FakeDb;
  let redis: FakeRedis;
  let mail: MailCapture;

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
    redis = installFakeRedis();
    mail = captureMail();
  });
  afterEach(() => {
    fake.restore();
    redis.restore();
    mail.restore();
    mock.restoreAll();
  });

  describe('inyección SQL', () => {
    for (const payload of SQLI) {
      it(`SEG-INY-01 login con «${payload.slice(0, 28)}» no entra y viaja como parámetro, no como SQL`, async () => {
        await world.addUser({ email: 'admin@fixora.test', role: 'administrador' });
        for (const body of [
          { email: payload, password: 'x' },
          { email: 'admin@fixora.test', password: payload },
        ]) {
          fake.operations.length = 0;
          const response = await server.post('/api/auth/login', { body });
          assert.ok([401, 400].includes(response.status), `status ${response.status}`);
          assert.equal(world.sessions.length, 0, 'no debe crearse sesión');
          assert.ok(!/syntax|pg_|postgres|SELECT|DROP/i.test(response.text), 'sin detalles de SQL');
        }
        // El texto del ataque llegó a la capa de datos únicamente como valor enlazado.
        const sent = fake.operations
          .flatMap((op) => op.params)
          .filter((p) => typeof p === 'string');
        assert.ok(
          sent.every((p) => p === 'admin@fixora.test' || p === payload.trim().toLowerCase()),
        );
      });
    }

    it('SEG-INY-02 forgot-password con SQL no revela cuentas ni rompe', async () => {
      for (const payload of SQLI) {
        const response = await server.post('/api/auth/forgot-password', {
          body: { email: payload },
        });
        assert.ok([200, 400].includes(response.status));
      }
      assert.equal(mail.sent.length, 0);
    });

    it('SEG-INY-03 parámetros de consulta y de ruta con SQL no producen 500 ni detalles del motor', async () => {
      const admin = await world.addUser({ role: 'administrador' });
      const { body } = await server.post('/api/auth/login', {
        body: { email: admin.email, password: admin.password },
      });
      const token = body.tokens.accessToken;
      for (const payload of SQLI) {
        const q = encodeURIComponent(payload);
        for (const path of [
          `/api/admin/supplier-applications?status=${q}&search=${q}`,
          `/api/users?role=${q}`,
          `/api/categories/${q}`,
        ]) {
          const response = await server.get(path, { token });
          assert.ok(response.status < 500, `${path} → ${response.status}`);
          assert.ok(!/syntax error|pg_catalog|relation "/i.test(response.text));
        }
      }
    });
  });

  it('SEG-INY-03b un id no numérico en una ruta pública responde 4xx, no 500', async () => {
    const response = await server.get(
      `/api/branches/${encodeURIComponent("' OR '1'='1")}/public`,
    );
    assert.ok(response.status >= 400 && response.status < 500, `respondió ${response.status}`);
  });

  describe('inyección de operadores y prototipos', () => {
    it('SEG-INY-04 objetos con operadores ({$ne:null}) en lugar de texto → 400', async () => {
      for (const body of [
        { email: { $ne: null }, password: { $ne: null } },
        { email: ['a@b.c'], password: 'x' },
        { email: 'a@b.c', password: { toString: 'x' } },
      ]) {
        const response = await server.post('/api/auth/login', { body });
        assert.equal(response.status, 400, JSON.stringify(body));
      }
      assert.equal(fake.operations.length, 0);
    });

    it('SEG-INY-05 contaminación de prototipos (__proto__, constructor) no altera la API', async () => {
      const response = await server.post('/api/auth/login', {
        rawBody:
          '{"__proto__":{"isAdmin":true,"role":"administrador"},"constructor":{"prototype":{"polluted":true}},"email":"a@b.c","password":"x"}',
      });
      assert.ok([400, 401].includes(response.status));
      assert.equal(({} as Record<string, unknown>).isAdmin, undefined);
      assert.equal(({} as Record<string, unknown>).polluted, undefined);
    });

    it('SEG-INY-06 campos extra en el registro (role, state) no permiten crear cuentas privilegiadas', async () => {
      const response = await server.post('/api/auth/register', {
        body: {
          email: 'astuto@fixora.test',
          password: 'Clave-Segura-123',
          name: 'A',
          lastname_p: 'B',
          role: 'administrador',
          role_id: 1,
          state: 'activo',
        },
      });
      // Sin rol «cliente» en la base simulada responde 500 controlado; lo importante: no insertó con rol ajeno.
      const inserts = fake.operations.filter((op) => op.kind === 'insert');
      for (const insert of inserts) {
        const values = JSON.stringify(insert.values, (_k, v) =>
          typeof v === 'bigint' ? String(v) : v,
        );
        assert.ok(!values.includes('administrador'));
      }
      assert.ok(response.status >= 400);
    });
  });

  describe('XSS', () => {
    for (const payload of XSS) {
      it(`SEG-XSS-01 «${payload.slice(0, 24)}» reflejado en errores sale como JSON no ejecutable`, async () => {
        const response = await server.get(`/api/no-existe/${encodeURIComponent(payload)}`);
        assert.equal(response.status, 404);
        assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'/);
      });
    }

    it('SEG-XSS-02 la API solo responde JSON (nunca text/html) en sus rutas', async () => {
      for (const path of ['/', '/health', '/api/categories', '/api/no-existe']) {
        const response = await server.get(path);
        assert.ok(!/text\/html/.test(response.headers.get('content-type') ?? ''), path);
      }
    });

    it('SEG-XSS-03 escapeHtml neutraliza los caracteres peligrosos', () => {
      const escaped = escapeHtml(`<script>alert("x")</script> & 'y'`);
      assert.ok(!/[<>"']/.test(escaped.replace(/&(lt|gt|quot|amp|#039);/g, '')));
      assert.equal(escapeHtml('<b>'), '&lt;b&gt;');
    });

    it('SEG-XSS-04 las plantillas de correo escapan el nombre de la persona', () => {
      for (const payload of XSS) {
        const mailHtml = renderPasswordResetEmail({
          email: 'a@b.c',
          name: payload,
          code: '123456',
          expiresInMinutes: 10,
        }).html;
        assert.ok(
          !mailHtml.includes(payload),
          `el HTML del correo contiene el payload sin escapar: ${payload}`,
        );
        assert.ok(!/<script>/i.test(mailHtml));
      }
    });
  });
});
