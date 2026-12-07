import '../helpers/test-env.ts';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import { AuthWorld } from '../helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../helpers/fake-db.ts';
import { installFakeRedis, type FakeRedis } from '../helpers/fake-redis.ts';
import { captureMail, type MailCapture } from '../helpers/mail.ts';
import { startTestServer, type TestServer } from '../helpers/http.ts';

/** SEG · Fuerza bruta y abuso (OWASP A04 Diseño inseguro / A07). */
describe('Seguridad · límite de peticiones y fuerza bruta', () => {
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

  it('SEG-RL-01 más de 10 intentos de login a la misma cuenta desde la misma IP → 429 con Retry-After', async () => {
    const ip = '203.0.113.10';
    const statuses: number[] = [];
    let last;
    for (let i = 0; i < 12; i++) {
      last = await server.post('/api/auth/login', {
        ip,
        body: { email: 'victima@fixora.test', password: `intento-${i}` },
      });
      statuses.push(last.status);
    }
    assert.equal(statuses.slice(0, 10).includes(429), false);
    assert.equal(statuses[10], 429);
    assert.equal(last!.body.error, 'TOO_MANY_REQUESTS');
    assert.ok(Number(last!.headers.get('retry-after')) > 0);
    assert.equal(last!.headers.get('ratelimit-remaining'), '0');
  });

  it('SEG-RL-02 el bloqueo es por cuenta+IP: otra cuenta desde la misma IP sigue pudiendo intentar', async () => {
    const ip = '203.0.113.11';
    for (let i = 0; i < 11; i++)
      await server.post('/api/auth/login', {
        ip,
        body: { email: 'uno@fixora.test', password: 'x' },
      });
    const other = await server.post('/api/auth/login', {
      ip,
      body: { email: 'dos@fixora.test', password: 'x' },
    });
    assert.equal(other.status, 401);
  });

  it('SEG-RL-03 rotar de IP no reinicia el contador del atacante en otra IP, pero tampoco castiga a otras personas', async () => {
    const a = await server.post('/api/auth/login', {
      ip: '198.51.100.1',
      body: { email: 'a@fixora.test', password: 'x' },
    });
    const b = await server.post('/api/auth/login', {
      ip: '198.51.100.2',
      body: { email: 'a@fixora.test', password: 'x' },
    });
    assert.equal(a.headers.get('ratelimit-remaining'), b.headers.get('ratelimit-remaining'));
  });

  it('SEG-RL-04 más de 100 intentos desde una misma IP (probando muchas cuentas) → 429', async () => {
    const ip = '203.0.113.12';
    let blocked = 0;
    for (let i = 0; i < 105; i++) {
      const response = await server.post('/api/auth/login', {
        ip,
        body: { email: `cuenta-${i}@fixora.test`, password: 'x' },
      });
      if (response.status === 429) blocked += 1;
    }
    assert.equal(blocked, 5);
  });

  it('SEG-RL-05 el límite cubre registro, verificación, reenvío y recuperación', async () => {
    const ip = '203.0.113.13';
    for (const path of [
      '/api/auth/register',
      '/api/auth/verify-email',
      '/api/auth/resend-verification',
      '/api/auth/forgot-password',
      '/api/auth/reset-password',
    ]) {
      let last = 0;
      for (let i = 0; i < 11; i++) {
        last = (await server.post(path, { ip, body: { email: `rl-${path.length}@fixora.test` } }))
          .status;
      }
      assert.equal(last, 429, path);
    }
  });

  it('SEG-RL-06 forgot-password no permite inundar de correos a una víctima (1 por minuto)', async () => {
    await world.addUser({ email: 'victima@fixora.test' });
    for (let i = 0; i < 8; i++) {
      await server.post('/api/auth/forgot-password', { body: { email: 'victima@fixora.test' } });
    }
    assert.equal(mail.sent.length, 1);
  });

  it('SEG-RL-07 adivinar el código de recuperación (000000–999999) se corta a los 5 intentos', async () => {
    const user = await world.addUser({ email: 'victima@fixora.test' });
    await server.post('/api/auth/forgot-password', { body: { email: user.email } });
    const real = mail.lastCode(user.email)!;
    const guess = real === '123456' ? '654321' : '123456';
    const codes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const response = await server.post('/api/auth/reset-password', {
        body: { email: user.email, code: guess, newPassword: 'Nueva-Clave-456' },
      });
      codes.push(response.body.error);
    }
    assert.deepEqual(codes.slice(0, 4), Array(4).fill('INVALID_RECOVERY_CODE'));
    assert.equal(codes[4], 'RECOVERY_ATTEMPTS_EXCEEDED');
    // Con el código correcto, ya tampoco sirve: hay que pedir uno nuevo.
    const late = await server.post('/api/auth/reset-password', {
      body: { email: user.email, code: real, newPassword: 'Nueva-Clave-456' },
    });
    assert.equal(late.status, 400);
  });

  it('SEG-RL-08 el bloqueo de cuenta tras 5 contraseñas erróneas no depende de la IP', async () => {
    const user = await world.addUser();
    let status = 0;
    for (let i = 1; i <= 5; i++) {
      status = (
        await server.post('/api/auth/login', { body: { email: user.email, password: `mal-${i}` } })
      ).status;
    }
    assert.equal(status, 423);
    const fromAnotherIp = await server.post('/api/auth/login', {
      ip: '192.0.2.99',
      body: { email: user.email, password: user.password },
    });
    assert.equal(fromAnotherIp.status, 423);
  });
});
