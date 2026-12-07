import '../helpers/test-env.ts';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';

import { AuthWorld } from '../helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../helpers/fake-db.ts';
import { installFakeRedis, type FakeRedis } from '../helpers/fake-redis.ts';
import { captureMail, type MailCapture } from '../helpers/mail.ts';
import { startTestServer, type TestServer } from '../helpers/http.ts';

/**
 * Integración cliente → API (Express) → servicios → base de datos.
 *
 * Cada prueba hace peticiones HTTP reales contra la aplicación real (createApp: seguridad, CORS,
 * límite de peticiones, rutas, controladores, servicios) y comprueba también lo que llegó a la capa
 * de base de datos: qué tablas se consultaron, qué se insertó y qué se actualizó.
 */
describe('Integración HTTP ↔ API ↔ base de datos', () => {
  let server: TestServer;
  let world: AuthWorld;
  let fake: FakeDb;
  let redis: FakeRedis;
  let mail: MailCapture;

  const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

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

  describe('POST /api/auth/login', () => {
    it('INT-01 consulta usuario+rol, reinicia intentos e inserta la sesión con el hash del refresh token', async () => {
      const user = await world.addUser({ email: 'ana@fixora.test', role: 'cliente' });
      const response = await server.post('/api/auth/login', {
        body: { email: 'ANA@fixora.test', password: user.password },
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.user.email, 'ana@fixora.test');
      assert.equal(response.headers.get('content-type')?.split(';')[0], 'application/json');

      const kinds = fake.operations.map((op) => `${op.kind}:${op.table}`);
      assert.deepEqual(kinds, ['select:users', 'update:users', 'insert:sessions']);

      const inserted = fake.operations[2]!.values as Record<string, unknown>;
      assert.equal(inserted.user_id, user.UniqueID);
      assert.equal(inserted.refresh_hash, sha256(response.body.tokens.refreshToken));
      assert.ok(inserted.expires_at instanceof Date);
      assert.ok((inserted.expires_at as Date).getTime() > Date.now() + 6 * 24 * 3600_000);
    });

    it('INT-02 una contraseña incorrecta actualiza los intentos y no inserta sesión', async () => {
      const user = await world.addUser();
      const response = await server.post('/api/auth/login', {
        body: { email: user.email, password: 'incorrecta' },
      });

      assert.equal(response.status, 401);
      assert.equal(response.body.error, 'INVALID_CREDENTIALS');
      assert.equal(fake.count('insert', 'sessions'), 0);
      assert.equal(fake.count('update', 'users'), 1);
      assert.equal(fake.operations.find((op) => op.kind === 'update')!.set?.failed_attempts, 1);
    });

    it('INT-03 un cuerpo inválido se rechaza con 400 sin tocar la base de datos', async () => {
      for (const body of [{}, { email: 'a@b.c' }, { password: 'x' }, { email: 1, password: 2 }]) {
        const response = await server.post('/api/auth/login', { body });
        assert.equal(response.status, 400, JSON.stringify(body));
        assert.equal(response.body.error, 'INVALID_INPUT');
      }
      assert.equal(fake.operations.length, 0);
    });

    it('INT-04 si la base de datos falla responde 500 genérico y no deja sesión', async () => {
      fake.setHandler(() => {
        throw new Error('connect ECONNREFUSED 10.0.0.5:5432 user=fixora_user');
      });
      const response = await server.post('/api/auth/login', {
        body: { email: 'a@fixora.test', password: 'Clave-Segura-123' },
      });

      assert.equal(response.status, 500);
      assert.equal(response.body.error, 'INTERNAL_SERVER_ERROR');
      assert.ok(!response.text.includes('ECONNREFUSED'));
      assert.ok(!response.text.includes('fixora_user'));
      assert.equal(world.sessions.length, 0);
    });
  });

  describe('Rutas protegidas', () => {
    it('INT-05 el middleware consulta la sesión en la base antes de entrar al controlador', async () => {
      const admin = await world.addUser({ role: 'administrador' });
      const { body } = await server.post('/api/auth/login', {
        body: { email: admin.email, password: admin.password },
      });
      fake.operations.length = 0;

      const response = await server.get('/api/users', { token: body.tokens.accessToken });
      assert.equal(response.status, 200);
      assert.equal(response.body.success, true);
      assert.equal(fake.operations[0]!.table, 'sessions', 'lo primero es validar la sesión');
      assert.equal(fake.operations[0]!.kind, 'select');
      assert.ok(fake.operations.length > 1, 'después el controlador consulta sus datos');
    });

    it('INT-06 un token inválido no genera ninguna consulta a la base de datos', async () => {
      const response = await server.get('/api/users', { token: 'basura' });
      assert.equal(response.status, 401);
      assert.equal(fake.operations.length, 0);
    });

    it('INT-07 un rol sin permiso se detiene antes del controlador (solo se consulta la sesión)', async () => {
      const client = await world.addUser({ role: 'cliente' });
      const { body } = await server.post('/api/auth/login', {
        body: { email: client.email, password: client.password },
      });
      fake.operations.length = 0;

      const response = await server.get('/api/users', { token: body.tokens.accessToken });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, 'INSUFFICIENT_PERMISSIONS');
      assert.deepEqual(
        fake.operations.map((op) => `${op.kind}:${op.table}`),
        ['select:sessions'],
      );
    });
  });

  describe('Renovación y cierre de sesión', () => {
    it('INT-08 POST /api/auth/refresh rota el hash guardado en la sesión', async () => {
      const user = await world.addUser();
      const login = await server.post('/api/auth/login', {
        body: { email: user.email, password: user.password },
      });
      fake.operations.length = 0;

      const refreshed = await server.post('/api/auth/refresh', {
        body: { refreshToken: login.body.tokens.refreshToken },
      });
      assert.equal(refreshed.status, 200);

      const update = fake.operations.find((op) => op.kind === 'update' && op.table === 'sessions')!;
      assert.equal(update.returning, true);
      assert.equal(update.set?.refresh_hash, sha256(refreshed.body.tokens.refreshToken));
      assert.equal(world.sessions[0]!.refresh_hash, sha256(refreshed.body.tokens.refreshToken));
    });

    it('INT-09 POST /api/auth/logout marca la sesión como revocada en la base', async () => {
      const user = await world.addUser();
      const login = await server.post('/api/auth/login', {
        body: { email: user.email, password: user.password },
      });
      const response = await server.post('/api/auth/logout', {
        body: { refreshToken: login.body.tokens.refreshToken },
      });

      assert.equal(response.status, 200);
      const update = fake.operations.find(
        (op) => op.kind === 'update' && op.table === 'sessions' && op.set?.revoked === true,
      );
      assert.ok(update, 'debe actualizar sessions.revoked = true');
      assert.equal(world.sessions[0]!.revoked, true);
    });

    it('INT-10 refresh y logout sin token responden 400 REFRESH_TOKEN_REQUIRED', async () => {
      for (const path of ['/api/auth/refresh', '/api/auth/logout']) {
        const response = await server.post(path, { body: {} });
        assert.equal(response.status, 400, path);
        assert.equal(response.body.error, 'REFRESH_TOKEN_REQUIRED');
      }
      assert.equal(fake.operations.length, 0);
    });
  });

  describe('Recuperación de contraseña (Redis + correo + base de datos)', () => {
    it('INT-11 forgot-password guarda el código hasheado en Redis y manda el correo', async () => {
      await world.addUser({ email: 'rosa@fixora.test' });
      const response = await server.post('/api/auth/forgot-password', {
        body: { email: 'rosa@fixora.test' },
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.success, true);
      assert.equal(mail.sent.length, 1);
      assert.equal(mail.sent[0]!.to, 'rosa@fixora.test');
      assert.ok(redis.store.size >= 2, 'llave del código y llave de límite');
    });

    it('INT-12 reset-password actualiza el hash en users y revoca las sesiones en una transacción', async () => {
      const user = await world.addUser({ email: 'rosa@fixora.test' });
      await server.post('/api/auth/login', {
        body: { email: user.email, password: user.password },
      });
      await server.post('/api/auth/forgot-password', { body: { email: user.email } });
      const code = mail.lastCode(user.email)!;
      fake.operations.length = 0;

      const response = await server.post('/api/auth/reset-password', {
        body: { email: user.email, code, newPassword: 'Nueva-Clave-456' },
      });

      assert.equal(response.status, 200);
      const updateUser = fake.operations.find(
        (op) => op.kind === 'update' && op.table === 'users',
      )!;
      const updateSessions = fake.operations.find(
        (op) => op.kind === 'update' && op.table === 'sessions',
      )!;
      assert.ok(await bcrypt.compare('Nueva-Clave-456', String(updateUser.set?.password_hash)));
      assert.equal(updateSessions.set?.revoked, true);
      assert.ok(world.sessions.every((s) => s.revoked));
    });

    it('INT-13 reset-password acepta newPassword (camelCase) y new_password (snake_case)', async () => {
      for (const field of ['newPassword', 'new_password']) {
        const user = await world.addUser({ email: `${field.toLowerCase()}@fixora.test` });
        await server.post('/api/auth/forgot-password', { body: { email: user.email } });
        const response = await server.post('/api/auth/reset-password', {
          body: { email: user.email, code: mail.lastCode(user.email), [field]: 'Nueva-Clave-456' },
        });
        assert.equal(response.status, 200, field);
      }
    });

    it('INT-14 los errores de validación y del servicio se traducen a respuestas JSON con código', async () => {
      const user = await world.addUser({ email: 'rosa@fixora.test' });
      const cases: Array<[unknown, number, string]> = [
        [{ email: user.email }, 400, 'INVALID_INPUT'],
        [
          { email: user.email, code: '12345', newPassword: 'Nueva-Clave-456' },
          400,
          'INVALID_RECOVERY_CODE',
        ],
        [{ email: user.email, code: '123456', newPassword: 'corta' }, 400, 'INVALID_PASSWORD'],
        [
          { email: user.email, code: '123456', newPassword: 'Nueva-Clave-456' },
          400,
          'RECOVERY_CODE_EXPIRED',
        ],
      ];
      for (const [body, status, code] of cases) {
        const response = await server.post('/api/auth/reset-password', { body });
        assert.equal(response.status, status, JSON.stringify(body));
        assert.equal(response.body.error, code);
      }
    });

    it('INT-15 con Redis caído la API responde 503 (no 500) y sigue viva', async () => {
      redis.setReady(false);
      const response = await server.post('/api/auth/forgot-password', {
        body: { email: 'rosa@fixora.test' },
      });
      assert.equal(response.status, 503);
      assert.equal(response.body.error, 'RECOVERY_SERVICE_UNAVAILABLE');
      assert.equal((await server.get('/health')).status, 200);
    });
  });

  describe('Registro', () => {
    it('INT-16 datos inválidos se rechazan en el servicio sin tocar la base de datos', async () => {
      const response = await server.post('/api/auth/register', {
        body: { email: 'mal', password: 'Clave-Segura-123', name: 'Ana', lastname_p: 'Ruiz' },
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, 'INVALID_EMAIL');
      assert.equal(fake.operations.length, 0);
    });

    it('INT-17 un correo ya registrado responde 409 y no inserta nada', async () => {
      fake.setHandler((op) => (op.kind === 'select' && op.table === 'users' ? [{ id: 7n }] : []));
      const response = await server.post('/api/auth/register', {
        body: {
          email: 'ana@fixora.test',
          password: 'Clave-Segura-123',
          name: 'Ana',
          lastname_p: 'Ruiz',
        },
      });
      assert.equal(response.status, 409);
      assert.equal(response.body.error, 'EMAIL_ALREADY_REGISTERED');
      assert.equal(fake.operations.filter((op) => op.kind === 'insert').length, 0);
    });
  });

  describe('Contrato HTTP general', () => {
    it('INT-18 GET / y GET /health responden con el estado del servicio', async () => {
      const root = await server.get('/');
      assert.equal(root.status, 200);
      assert.equal(root.body.status, 'online');
      const health = await server.get('/health');
      assert.deepEqual(health.body, { status: 'ok', service: 'Fixora-Api' });
    });

    it('INT-19 una ruta inexistente responde 404 ROUTE_NOT_FOUND en JSON', async () => {
      const response = await server.get('/api/no-existe');
      assert.equal(response.status, 404);
      assert.equal(response.body.error, 'ROUTE_NOT_FOUND');
    });

    it('INT-20 un JSON mal formado responde 400 INVALID_JSON', async () => {
      const response = await server.post('/api/auth/login', { rawBody: '{"email": "a@b.c", ' });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, 'INVALID_JSON');
    });

    it('INT-21 un cuerpo de más de 20 KB responde 413 PAYLOAD_TOO_LARGE', async () => {
      const response = await server.post('/api/auth/login', {
        body: { email: 'a@b.c', password: 'x'.repeat(25_000) },
      });
      assert.equal(response.status, 413);
      assert.equal(response.body.error, 'PAYLOAD_TOO_LARGE');
    });

    it('INT-22 las rutas públicas de consulta responden 200 sin token', async () => {
      for (const path of ['/api/categories', '/api/document-types']) {
        const response = await server.get(path);
        assert.equal(response.status, 200, path);
      }
    });

    it('INT-23 los BigInt de la base de datos se serializan a JSON sin romper la respuesta', async () => {
      const admin = await world.addUser({ role: 'administrador' });
      const { body } = await server.post('/api/auth/login', {
        body: { email: admin.email, password: admin.password },
      });
      assert.equal(typeof body.user.id, 'string');
      assert.equal(body.user.id, admin.UniqueID.toString());
    });
  });
});
