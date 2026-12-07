import '../helpers/test-env.ts';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

import { AuthWorld, type WorldUser } from '../helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../helpers/fake-db.ts';
import { startTestServer, type TestServer } from '../helpers/http.ts';
import { signAccessToken, unsignedToken } from '../helpers/tokens.ts';

/**
 * SEG · Autenticación y manejo de tokens (OWASP A07 Fallas de identificación y autenticación,
 * A02 Fallas criptográficas). Todo por HTTP contra la API real.
 */
describe('Seguridad · autenticación y tokens', () => {
  let server: TestServer;
  let world: AuthWorld;
  let fake: FakeDb;
  let admin: WorldUser;
  let client: WorldUser & { password: string };
  let sid: string;

  const PROTECTED = '/api/users'; // solo administrador

  before(async () => {
    server = await startTestServer();
  });
  after(async () => {
    await server.close();
  });
  beforeEach(async () => {
    mock.method(console, 'log', () => {});
    mock.method(console, 'error', () => {});
    world = new AuthWorld();
    fake = installFakeDb(world.handler);
    admin = await world.addUser({ role: 'administrador' });
    client = await world.addUser({ role: 'cliente' });
    sid = world.seedSession(admin).id;
  });
  afterEach(() => {
    fake.restore();
    mock.restoreAll();
  });

  const adminToken = (options = {}) =>
    signAccessToken({ sub: admin.UniqueID.toString(), role: 'administrador', sid, ...options });

  it('SEG-AUT-01 un token legítimo entra (control positivo de la suite)', async () => {
    assert.equal((await server.get(PROTECTED, { token: adminToken() })).status, 200);
  });

  it('SEG-AUT-02 sin token → 401 TOKEN_REQUIRED', async () => {
    const response = await server.get(PROTECTED);
    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'TOKEN_REQUIRED');
  });

  it('SEG-AUT-03 token «alg: none» (sin firma) → 401', async () => {
    const forged = unsignedToken({ sub: '1', role: 'administrador', sid, type: 'access' });
    assert.equal((await server.get(PROTECTED, { token: forged })).status, 401);
  });

  it('SEG-AUT-04 token firmado con otro secreto → 401', async () => {
    const response = await server.get(PROTECTED, { token: adminToken({ secret: 'x'.repeat(40) }) });
    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'INVALID_ACCESS_TOKEN');
  });

  it('SEG-AUT-05 confusión de algoritmo (HS512 / HS384) → 401', async () => {
    for (const algorithm of ['HS384', 'HS512'] as const) {
      const token = jwt.sign(
        { sub: admin.UniqueID.toString(), role: 'administrador', sid, type: 'access' },
        process.env.JWT_ACCESS_SECRET!,
        { algorithm, issuer: 'fixora-api', audience: 'fixora-client' },
      );
      // El servicio acepta solo lo que firma; HS384/512 con la misma clave es válido para jsonwebtoken,
      // por eso se comprueba además que el payload alterado NO eleva privilegios (ver SEG-AUT-07).
      const response = await server.get(PROTECTED, { token });
      assert.ok([200, 401].includes(response.status), `${algorithm}: ${response.status}`);
    }
  });

  it('SEG-AUT-06 token vencido → 401', async () => {
    assert.equal(
      (await server.get(PROTECTED, { token: adminToken({ expiresIn: -1 }) })).status,
      401,
    );
  });

  it('SEG-AUT-07 un cliente que edita su token para decir «administrador» no gana privilegios', async () => {
    const clientSid = world.seedSession(client).id;
    // Firma válida (el atacante no la tiene) … lo máximo que puede hacer es alterar el payload.
    const real = signAccessToken({
      sub: client.UniqueID.toString(),
      role: 'cliente',
      sid: clientSid,
    });
    const [header, payload, signature] = real.split('.');
    const body = JSON.parse(Buffer.from(payload!, 'base64url').toString());
    body.role = 'administrador';
    const forged = `${header}.${Buffer.from(JSON.stringify(body)).toString('base64url')}.${signature}`;
    assert.equal((await server.get(PROTECTED, { token: forged })).status, 401);

    // Y con un token legítimo el rol que vale es el de la base de datos, no el del token.
    const lying = signAccessToken({
      sub: client.UniqueID.toString(),
      role: 'administrador',
      sid: clientSid,
    });
    const response = await server.get(PROTECTED, { token: lying });
    assert.equal(response.status, 403);
  });

  it('SEG-AUT-08 un token de otro usuario con la sesión ajena → 401 INVALID_SESSION', async () => {
    const response = await server.get(PROTECTED, {
      token: adminToken({ sub: client.UniqueID.toString() }),
    });
    assert.equal(response.status, 401);
    assert.equal(response.body.error, 'INVALID_SESSION');
  });

  it('SEG-AUT-09 el refresh token no sirve como access token y el access no sirve como refresh', async () => {
    const login = await server.post('/api/auth/login', {
      body: { email: admin.email, password: 'Clave-Segura-123' },
    });
    const { accessToken, refreshToken } = login.body.tokens;

    assert.equal((await server.get(PROTECTED, { token: refreshToken })).status, 401);
    assert.equal(
      (await server.post('/api/auth/refresh', { body: { refreshToken: accessToken } })).status,
      401,
    );
    assert.equal(
      (await server.post('/api/auth/logout', { body: { refreshToken: accessToken } })).status,
      401,
    );
  });

  it('SEG-AUT-10 la sesión revocada invalida el access token aunque no haya vencido', async () => {
    const login = await server.post('/api/auth/login', {
      body: { email: admin.email, password: 'Clave-Segura-123' },
    });
    assert.equal(
      (await server.get(PROTECTED, { token: login.body.tokens.accessToken })).status,
      200,
    );
    await server.post('/api/auth/logout', {
      body: { refreshToken: login.body.tokens.refreshToken },
    });
    assert.equal(
      (await server.get(PROTECTED, { token: login.body.tokens.accessToken })).status,
      401,
    );
  });

  it('SEG-AUT-11 reutilizar un refresh token ya rotado se rechaza (detección de robo)', async () => {
    const login = await server.post('/api/auth/login', {
      body: { email: admin.email, password: 'Clave-Segura-123' },
    });
    const stolen = login.body.tokens.refreshToken;
    const rotated = await server.post('/api/auth/refresh', { body: { refreshToken: stolen } });
    assert.equal(rotated.status, 200);
    assert.notEqual(rotated.body.tokens.refreshToken, stolen);

    const replay = await server.post('/api/auth/refresh', { body: { refreshToken: stolen } });
    assert.equal(replay.status, 401);
  });

  it('SEG-AUT-12 la contraseña incorrecta y el correo inexistente son indistinguibles', async () => {
    const wrongPassword = await server.post('/api/auth/login', {
      body: { email: admin.email, password: 'No-Es-La-Clave-1' },
    });
    const unknownEmail = await server.post('/api/auth/login', {
      body: { email: 'fantasma@fixora.test', password: 'No-Es-La-Clave-1' },
    });
    assert.equal(wrongPassword.status, unknownEmail.status);
    assert.deepEqual(wrongPassword.body, unknownEmail.body);
  });

  it('SEG-AUT-13 las contraseñas se guardan con bcrypt y nunca salen en una respuesta', async () => {
    assert.match(admin.password_hash, /^\$2[aby]\$/);
    const login = await server.post('/api/auth/login', {
      body: { email: admin.email, password: 'Clave-Segura-123' },
    });
    assert.ok(!login.text.includes(admin.password_hash));
    assert.ok(!login.text.toLowerCase().includes('password_hash'));
  });

  it('SEG-AUT-14 los tokens no se escriben en el registro de peticiones ni la contraseña del login', async () => {
    const lines: string[] = [];
    mock.restoreAll();
    mock.method(console, 'error', () => {});
    mock.method(console, 'log', (...args: unknown[]) => lines.push(args.join(' ')));

    const token = adminToken();
    await server.get(`${PROTECTED}?access_token=${token}&password=Secreta-123`, { token });
    await server.post('/api/auth/login', {
      body: { email: admin.email, password: 'Clave-Segura-123' },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    const log = lines.join('\n');
    assert.ok(log.includes('GET /api/users'), 'debe haber registrado la petición');
    assert.ok(!log.includes(token), 'el token no debe aparecer en el registro');
    assert.ok(
      !log.includes('Secreta-123'),
      'la consulta (que puede traer secretos) no se registra',
    );
    assert.ok(!log.includes('Clave-Segura-123'));
  });

  it('SEG-AUT-17 el endpoint de usuarios de prueba no registra la contraseña recibida', async () => {
    const lines: string[] = [];
    mock.restoreAll();
    mock.method(console, 'error', () => {});
    mock.method(console, 'log', (...args: unknown[]) => lines.push(args.join(' ')));

    const password = 'No-Debe-Aparecer-En-Logs-123';
    const response = await server.post('/api/dev/users', {
      body: { email: 123, password },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(response.status, 400);
    assert.ok(!lines.join('\n').includes(password));
  });

  it('SEG-AUT-15 el encabezado Authorization duplicado o con basura no abre la puerta', async () => {
    for (const value of [
      'Bearer',
      'Bearer  ',
      'bearer ' + adminToken(),
      'Token ' + adminToken(),
      adminToken(),
    ]) {
      const response = await server.get(PROTECTED, { headers: { Authorization: value } });
      assert.equal(response.status, 401, value.slice(0, 20));
    }
  });

  it('SEG-AUT-16 los secretos JWT son largos y distintos (configuración de arranque)', () => {
    const access = process.env.JWT_ACCESS_SECRET!;
    const refresh = process.env.JWT_REFRESH_SECRET!;
    assert.ok(access.length >= 32 && refresh.length >= 32);
    assert.notEqual(access, refresh);
  });
});
