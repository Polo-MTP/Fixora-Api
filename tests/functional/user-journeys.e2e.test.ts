import '../helpers/test-env.ts';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { AuthWorld } from '../helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../helpers/fake-db.ts';
import { installFakeRedis, type FakeRedis } from '../helpers/fake-redis.ts';
import { captureMail, type MailCapture } from '../helpers/mail.ts';
import { startTestServer, type TestServer } from '../helpers/http.ts';

/**
 * Pruebas funcionales de extremo a extremo: recorridos completos de una persona usuaria contra la
 * API en ejecución, a través de HTTP. Cada recorrido encadena varias peticiones y comparte estado
 * (usuarios, sesiones, códigos de recuperación) como lo haría el sistema real.
 *
 * La base de datos y Redis son simulados en memoria (ver tests/helpers); la versión contra
 * PostgreSQL y Redis reales está en tests/e2e-live.
 */
describe('E2E · recorridos de usuario', () => {
  let server: TestServer;
  let world: AuthWorld;
  let fake: FakeDb;
  let redis: FakeRedis;
  let mail: MailCapture;

  const login = (email: string, password: string) =>
    server.post('/api/auth/login', { body: { email, password } });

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

  it('E2E-01 Cliente: iniciar sesión → usar la API → renovar → cerrar sesión → ya no entra', async () => {
    const client = await world.addUser({ role: 'cliente', email: 'carla@fixora.test' });

    // 1. Inicia sesión.
    const session = await login(client.email, client.password);
    assert.equal(session.status, 200);
    const { accessToken, refreshToken } = session.body.tokens;

    // 2. Usa una ruta de cliente y se le niega una de administración.
    assert.equal((await server.get('/api/me/services', { token: accessToken })).status, 200);
    assert.equal((await server.get('/api/admin/dashboard', { token: accessToken })).status, 403);

    // 3. Renueva la sesión; el token nuevo funciona.
    const renewed = await server.post('/api/auth/refresh', { body: { refreshToken } });
    assert.equal(renewed.status, 200);
    const newAccess = renewed.body.tokens.accessToken;
    assert.equal((await server.get('/api/me/services', { token: newAccess })).status, 200);

    // 4. El refresh token anterior ya no sirve (rotación).
    const reused = await server.post('/api/auth/refresh', { body: { refreshToken } });
    assert.equal(reused.status, 401);

    // 5. Cierra sesión con el refresh token vigente.
    const out = await server.post('/api/auth/logout', {
      body: { refreshToken: renewed.body.tokens.refreshToken },
    });
    assert.equal(out.status, 200);

    // 6. Ni el access token ni el refresh token funcionan después.
    const denied = await server.get('/api/me/services', { token: newAccess });
    assert.equal(denied.status, 401);
    assert.equal(denied.body.error, 'INVALID_SESSION');
    const noRefresh = await server.post('/api/auth/refresh', {
      body: { refreshToken: renewed.body.tokens.refreshToken },
    });
    assert.equal(noRefresh.status, 401);
  });

  it('E2E-02 Recuperación de contraseña completa: solicitar → código por correo → nueva contraseña → entrar', async () => {
    const user = await world.addUser({ email: 'rosa@fixora.test', password: 'Clave-Vieja-123' });
    const open = await login(user.email, 'Clave-Vieja-123');
    assert.equal(open.status, 200);

    // 1. Pide el código; la respuesta es la misma exista o no la cuenta.
    const forgot = await server.post('/api/auth/forgot-password', { body: { email: user.email } });
    assert.equal(forgot.status, 200);
    const unknown = await server.post('/api/auth/forgot-password', {
      body: { email: 'nadie@fixora.test' },
    });
    assert.deepEqual(unknown.body, forgot.body);

    // 2. Lee el código del correo y establece la contraseña nueva.
    const code = mail.lastCode(user.email);
    assert.match(code ?? '', /^\d{6}$/);
    const reset = await server.post('/api/auth/reset-password', {
      body: { email: user.email, code, newPassword: 'Clave-Nueva-456' },
    });
    assert.equal(reset.status, 200);

    // 3. La sesión que estaba abierta se cerró.
    const stale = await server.get('/api/me/services', { token: open.body.tokens.accessToken });
    assert.equal(stale.status, 401);

    // 4. La contraseña vieja ya no entra; la nueva sí.
    assert.equal((await login(user.email, 'Clave-Vieja-123')).status, 401);
    assert.equal((await login(user.email, 'Clave-Nueva-456')).status, 200);

    // 5. El código no se puede usar dos veces.
    const again = await server.post('/api/auth/reset-password', {
      body: { email: user.email, code, newPassword: 'Otra-Clave-789' },
    });
    assert.equal(again.status, 400);
  });

  it('E2E-03 Cuenta bloqueada por intentos fallidos: se bloquea, sigue bloqueada y la recuperación la libera', async () => {
    const user = await world.addUser({ email: 'luis@fixora.test' });

    for (let attempt = 1; attempt <= 4; attempt++) {
      assert.equal((await login(user.email, `mal-${attempt}`)).status, 401);
    }
    const locked = await login(user.email, 'mal-5');
    assert.equal(locked.status, 423);
    assert.equal(locked.body.error, 'ACCOUNT_TEMPORARILY_LOCKED');

    // Con la contraseña correcta tampoco entra mientras dura el bloqueo.
    assert.equal((await login(user.email, user.password)).status, 423);

    // Recupera la contraseña: el bloqueo se levanta.
    await server.post('/api/auth/forgot-password', { body: { email: user.email } });
    const reset = await server.post('/api/auth/reset-password', {
      body: { email: user.email, code: mail.lastCode(user.email), newPassword: 'Clave-Nueva-456' },
    });
    assert.equal(reset.status, 200);
    assert.equal((await login(user.email, 'Clave-Nueva-456')).status, 200);
  });

  it('E2E-04 Proveedor en revisión: sesión limitada a su solicitud, sin acceso al resto', async () => {
    const supplier = await world.addUser({
      role: 'proveedor',
      state: 'por_aprobar',
      email: 'taller@fixora.test',
    });
    const session = await login(supplier.email, supplier.password);

    assert.equal(session.status, 200);
    assert.equal(session.body.user.status, 'por_aprobar');
    const token = session.body.tokens.accessToken;

    // Su solicitud sí es accesible: pasa la autenticación (puede responder 200 o 404 según los datos).
    const own = await server.get('/api/supplier-applications/me', { token });
    assert.ok(
      ![401, 403].includes(own.status),
      `la solicitud propia debe estar permitida (fue ${own.status})`,
    );

    // Todo lo demás se le niega.
    for (const [method, path] of [
      ['GET', '/api/me'],
      ['GET', '/api/agenda'],
      ['GET', '/api/income'],
      ['GET', '/api/search/branches'],
      ['POST', '/api/service-requests'],
    ] as const) {
      const response = await server.request(method, path, {
        token,
        body: method === 'POST' ? {} : undefined,
      });
      assert.equal(response.status, 403, `${method} ${path}`);
      assert.equal(response.body.error, 'ACCOUNT_NOT_ACTIVE');
    }

    // Una vez aprobado, el mismo usuario inicia sesión normal y ya no es limitada.
    supplier.state = 'activo';
    const approved = await login(supplier.email, supplier.password);
    assert.equal(approved.body.user.status, 'activo');
    const full = await server.get('/api/stats', { token: approved.body.tokens.accessToken });
    assert.notEqual(full.status, 403, 'con la cuenta activa ya no recibe ACCOUNT_NOT_ACTIVE');
  });

  it('E2E-05 Cada rol ve solo lo suyo (administrador, soporte, cliente, proveedor)', async () => {
    const people = {
      administrador: await world.addUser({ role: 'administrador', email: 'admin@fixora.test' }),
      soporte: await world.addUser({ role: 'soporte', email: 'soporte@fixora.test' }),
      cliente: await world.addUser({ role: 'cliente', email: 'cliente@fixora.test' }),
      proveedor: await world.addUser({ role: 'proveedor', email: 'proveedor@fixora.test' }),
    };
    const tokens: Record<string, string> = {};
    for (const [role, person] of Object.entries(people)) {
      tokens[role] = (await login(person.email, person.password)).body.tokens.accessToken;
    }

    // [ruta, roles que SÍ pueden entrar]
    const matrix: Array<[string, string[]]> = [
      ['/api/admin/dashboard', ['administrador']],
      ['/api/admin/supplier-applications', ['administrador']],
      ['/api/users', ['administrador']],
      ['/api/support/inbox', ['administrador', 'soporte']],
      ['/api/me/services', ['cliente']],
    ];
    for (const [path, allowed] of matrix) {
      for (const role of Object.keys(people)) {
        const response = await server.get(path, { token: tokens[role] });
        if (allowed.includes(role)) {
          assert.ok(
            ![401, 403].includes(response.status),
            `${role} debe entrar a ${path} (fue ${response.status})`,
          );
        } else {
          assert.equal(response.status, 403, `${role} no debe entrar a ${path}`);
        }
      }
    }
  });

  it('E2E-06 Si el administrador bloquea la cuenta durante una sesión, la persona queda fuera de inmediato', async () => {
    const user = await world.addUser({ role: 'cliente' });
    const session = await login(user.email, user.password);
    const token = session.body.tokens.accessToken;
    assert.equal((await server.get('/api/me/services', { token })).status, 200);

    user.state = 'bloqueada';

    const denied = await server.get('/api/me/services', { token });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error, 'ACCOUNT_NOT_ACTIVE');
    const renew = await server.post('/api/auth/refresh', {
      body: { refreshToken: session.body.tokens.refreshToken },
    });
    assert.equal(renew.status, 403);
    assert.equal((await login(user.email, user.password)).status, 403);
  });

  it('E2E-07 Varios dispositivos: cada uno tiene su sesión; cerrar una no cierra las demás', async () => {
    const user = await world.addUser();
    const phone = await login(user.email, user.password);
    const web = await login(user.email, user.password);

    await server.post('/api/auth/logout', {
      body: { refreshToken: phone.body.tokens.refreshToken },
    });

    assert.equal(
      (await server.get('/api/me/services', { token: phone.body.tokens.accessToken })).status,
      401,
    );
    assert.equal(
      (await server.get('/api/me/services', { token: web.body.tokens.accessToken })).status,
      200,
    );
  });

  it('E2E-08 Al restablecer la contraseña se cierran las sesiones de TODOS los dispositivos', async () => {
    const user = await world.addUser({ email: 'multi@fixora.test' });
    const phone = await login(user.email, user.password);
    const web = await login(user.email, user.password);

    await server.post('/api/auth/forgot-password', { body: { email: user.email } });
    await server.post('/api/auth/reset-password', {
      body: { email: user.email, code: mail.lastCode(user.email), newPassword: 'Clave-Nueva-456' },
    });

    for (const device of [phone, web]) {
      assert.equal(
        (await server.get('/api/me/services', { token: device.body.tokens.accessToken })).status,
        401,
      );
      assert.equal(
        (
          await server.post('/api/auth/refresh', {
            body: { refreshToken: device.body.tokens.refreshToken },
          })
        ).status,
        401,
      );
    }
  });

  it('E2E-09 Registro: los datos inválidos se corrigen campo por campo y el correo repetido se detecta', async () => {
    const base = {
      email: 'nueva@fixora.test',
      password: 'Clave-Segura-123',
      name: 'Nora',
      lastname_p: 'Paz',
    };
    const attempts: Array<[Record<string, unknown>, number, string]> = [
      [{ ...base, email: 'sin-arroba' }, 400, 'INVALID_EMAIL'],
      [{ ...base, password: 'corta' }, 400, 'INVALID_PASSWORD'],
      [{ ...base, name: '' }, 400, 'INVALID_NAME'],
      [{ ...base, lastname_p: '' }, 400, 'INVALID_LASTNAME'],
      [{ ...base, phone: '1'.repeat(31) }, 400, 'INVALID_PHONE'],
      [{ ...base, birth_date: '1990-02-30' }, 400, 'INVALID_BIRTH_DATE'],
    ];
    for (const [body, status, code] of attempts) {
      const response = await server.post('/api/auth/register', { body });
      assert.equal(response.status, status, code);
      assert.equal(response.body.error, code);
    }

    fake.setHandler((op) => (op.kind === 'select' && op.table === 'users' ? [{ id: 1n }] : []));
    const duplicate = await server.post('/api/auth/register', { body: base });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error, 'EMAIL_ALREADY_REGISTERED');
  });

  it('E2E-10 El administrador solo da de alta personal si es el administrador principal (controlador)', async () => {
    const client = await world.addUser({ role: 'cliente' });
    const session = await login(client.email, client.password);
    const response = await server.post('/api/admin/staff', {
      token: session.body.tokens.accessToken,
      body: {
        email: 'nuevo@fixora.test',
        password: 'Clave-Segura-123',
        name: 'N',
        lastname_p: 'P',
        role: 'administrador',
      },
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.error, 'INSUFFICIENT_PERMISSIONS');
  });
});
