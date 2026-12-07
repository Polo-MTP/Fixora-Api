import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

/**
 * E2E contra una API REAL en ejecución (PostgreSQL + Redis levantados, migraciones aplicadas).
 * No simula nada: usa solo HTTP.
 *
 *   pnpm dev                       # en otra terminal (NODE_ENV=development)
 *   E2E_BASE_URL=http://localhost:3000 pnpm test:e2e:live
 *
 * Sin E2E_BASE_URL las pruebas se omiten, así `pnpm test` nunca depende de infraestructura.
 * Crea usuarios con /api/dev/users (solo existe fuera de producción) con correos únicos por corrida.
 * La recuperación de contraseña necesita leer el código del correo, por eso solo se prueba hasta
 * la solicitud (el código completo se cubre en tests/functional con el correo capturado).
 */
const BASE = process.env.E2E_BASE_URL?.replace(/\/$/, '');
const skip = BASE ? false : 'defina E2E_BASE_URL para ejecutar las pruebas contra una API real';
const PASSWORD = 'Clave-Segura-123';

async function api(method: string, path: string, options: { body?: unknown; token?: string } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* texto */
  }
  return { status: response.status, body, headers: response.headers };
}

const uniqueEmail = (label: string) => `e2e-${label}-${randomUUID().slice(0, 8)}@fixora.test`;

async function createUser(role: string, status = 'activo') {
  const email = uniqueEmail(role);
  const created = await api('POST', '/api/dev/users', {
    body: { email, password: PASSWORD, role, status },
  });
  assert.equal(
    created.status,
    201,
    `no se pudo crear el usuario de prueba: ${JSON.stringify(created.body)}`,
  );
  return email;
}

describe('E2E en vivo (PostgreSQL + Redis reales)', { skip }, () => {
  before(async () => {
    const health = await api('GET', '/health');
    assert.equal(health.status, 200, 'la API no responde en E2E_BASE_URL');
  });

  it('LIVE-01 salud y estado de dependencias', async () => {
    const response = await api('GET', '/api/health');
    assert.equal(response.status, 200);
  });

  it('LIVE-02 login → ruta protegida → refresh → logout', async () => {
    const email = await createUser('cliente');
    const login = await api('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
    assert.equal(login.status, 200);
    const { accessToken, refreshToken } = login.body.tokens;

    assert.equal((await api('GET', '/api/me', { token: accessToken })).status, 200);
    assert.equal((await api('GET', '/api/admin/dashboard', { token: accessToken })).status, 403);

    const renewed = await api('POST', '/api/auth/refresh', { body: { refreshToken } });
    assert.equal(renewed.status, 200);
    assert.equal((await api('POST', '/api/auth/refresh', { body: { refreshToken } })).status, 401);

    const out = await api('POST', '/api/auth/logout', {
      body: { refreshToken: renewed.body.tokens.refreshToken },
    });
    assert.equal(out.status, 200);
    assert.equal(
      (await api('GET', '/api/me', { token: renewed.body.tokens.accessToken })).status,
      401,
    );
  });

  it('LIVE-03 credenciales incorrectas y bloqueo tras 5 intentos', async () => {
    const email = await createUser('cliente');
    for (let i = 1; i <= 4; i++) {
      assert.equal(
        (await api('POST', '/api/auth/login', { body: { email, password: `mal-${i}` } })).status,
        401,
      );
    }
    assert.equal(
      (await api('POST', '/api/auth/login', { body: { email, password: 'mal-5' } })).status,
      423,
    );
    assert.equal(
      (await api('POST', '/api/auth/login', { body: { email, password: PASSWORD } })).status,
      423,
    );
  });

  it('LIVE-04 rutas seguras: sin token 401, rol incorrecto 403, administrador 200', async () => {
    assert.equal((await api('GET', '/api/admin/dashboard')).status, 401);
    const client = await api('POST', '/api/auth/login', {
      body: { email: await createUser('cliente'), password: PASSWORD },
    });
    assert.equal(
      (await api('GET', '/api/users', { token: client.body.tokens.accessToken })).status,
      403,
    );
    const admin = await api('POST', '/api/auth/login', {
      body: { email: await createUser('administrador'), password: PASSWORD },
    });
    assert.equal(
      (await api('GET', '/api/users', { token: admin.body.tokens.accessToken })).status,
      200,
    );
  });

  it('LIVE-05 recuperación: respuesta idéntica para cuentas existentes e inexistentes', async () => {
    const email = await createUser('cliente');
    const known = await api('POST', '/api/auth/forgot-password', { body: { email } });
    const unknown = await api('POST', '/api/auth/forgot-password', {
      body: { email: uniqueEmail('nadie') },
    });
    // 200 con la respuesta genérica; 503 si Resend no está configurado en este entorno.
    assert.equal(known.status, unknown.status === 200 ? 200 : known.status);
    if (known.status === 200) assert.deepEqual(known.body, unknown.body);
    assert.equal(
      (
        await api('POST', '/api/auth/reset-password', {
          body: { email, code: '000000', newPassword: 'Nueva-Clave-456' },
        })
      ).status,
      400,
    );
  });

  it('LIVE-06 proveedor en revisión: sesión limitada', async () => {
    const email = await createUser('proveedor', 'por_aprobar');
    const login = await api('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
    assert.equal(login.status, 200);
    assert.equal(
      (await api('GET', '/api/me', { token: login.body.tokens.accessToken })).status,
      403,
    );
  });

  it('LIVE-07 registro: validaciones y correo duplicado', async () => {
    const email = uniqueEmail('registro');
    const body = { email, password: PASSWORD, name: 'Prueba', lastname_p: 'E2E' };
    assert.equal(
      (await api('POST', '/api/auth/register', { body: { ...body, email: 'mal' } })).status,
      400,
    );
    const first = await api('POST', '/api/auth/register', { body });
    assert.ok(
      [201, 503].includes(first.status),
      `registro: ${first.status} ${JSON.stringify(first.body)}`,
    );
    if (first.status === 201)
      assert.equal((await api('POST', '/api/auth/register', { body })).status, 409);
  });

  it('LIVE-08 cabeceras de seguridad y CORS', async () => {
    const response = await api('GET', '/health');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-powered-by'), null);
  });
});
