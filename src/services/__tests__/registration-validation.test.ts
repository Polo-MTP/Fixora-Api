import '../../../tests/helpers/test-env.ts';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { registerClient, verifyEmail, resendVerificationCode } from '../registration.service.ts';
import { AuthError } from '../auth.service.ts';
import { installFakeDb, type FakeDb } from '../../../tests/helpers/fake-db.ts';

const valid = {
  email: 'cliente@fixora.test',
  password: 'Clave-Segura-123',
  name: 'Carla',
  lastname_p: 'Núñez',
};

async function rejects(promise: Promise<unknown>, status: number, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof AuthError, `debe ser AuthError, fue ${String(error)}`);
    assert.equal(error.statusCode, status);
    assert.equal(error.code, code);
    return true;
  });
}

describe('Registro de cliente: validación de entradas', () => {
  let fake: FakeDb;
  beforeEach(() => {
    fake = installFakeDb(() => []);
  });
  afterEach(() => fake.restore());

  const attempt = (changes: Record<string, unknown>) =>
    registerClient({ ...valid, ...changes } as never);

  it('no consulta la base de datos si los datos no son válidos', async () => {
    await rejects(attempt({ email: 'mal' }), 400, 'INVALID_EMAIL');
    assert.equal(fake.operations.length, 0);
  });

  for (const field of ['email', 'password', 'name', 'lastname_p']) {
    it(`exige «${field}» como texto`, async () => {
      await rejects(attempt({ [field]: undefined }), 400, 'INVALID_INPUT');
      await rejects(attempt({ [field]: 123 }), 400, 'INVALID_INPUT');
      await rejects(attempt({ [field]: { $gt: '' } }), 400, 'INVALID_INPUT');
    });
  }

  it('los campos opcionales, si vienen, deben ser texto', async () => {
    await rejects(attempt({ phone: 5551234567 }), 400, 'INVALID_INPUT');
    await rejects(attempt({ lastname_m: ['x'] }), 400, 'INVALID_INPUT');
    await rejects(attempt({ birth_date: 19900101 }), 400, 'INVALID_INPUT');
  });

  for (const email of [
    'sin-arroba',
    'a@b',
    '@fixora.test',
    'a b@fixora.test',
    `${'x'.repeat(250)}@a.com`,
  ]) {
    it(`rechaza el correo «${email.slice(0, 30)}»`, async () => {
      await rejects(attempt({ email }), 400, 'INVALID_EMAIL');
    });
  }

  it('rechaza contraseñas de menos de 8 caracteres', async () => {
    await rejects(attempt({ password: 'Corta-1' }), 400, 'INVALID_PASSWORD');
  });

  it('rechaza contraseñas de más de 72 bytes (límite de bcrypt), también con multibyte', async () => {
    await rejects(attempt({ password: 'a'.repeat(73) }), 400, 'INVALID_PASSWORD');
    await rejects(attempt({ password: 'ñ'.repeat(37) }), 400, 'INVALID_PASSWORD');
  });

  it('rechaza nombre y apellido vacíos o demasiado largos', async () => {
    await rejects(attempt({ name: '   ' }), 400, 'INVALID_NAME');
    await rejects(attempt({ name: 'x'.repeat(101) }), 400, 'INVALID_NAME');
    await rejects(attempt({ lastname_p: '' }), 400, 'INVALID_LASTNAME');
    await rejects(attempt({ lastname_p: 'x'.repeat(101) }), 400, 'INVALID_LASTNAME');
    await rejects(attempt({ lastname_m: 'x'.repeat(101) }), 400, 'INVALID_LASTNAME');
  });

  it('rechaza un teléfono de más de 30 caracteres', async () => {
    await rejects(attempt({ phone: '1'.repeat(31) }), 400, 'INVALID_PHONE');
  });

  for (const date of ['31/12/1990', '1990-13-01', '1990-02-30', 'ayer', '1990-1-1']) {
    it(`rechaza la fecha de nacimiento «${date}»`, async () => {
      await rejects(attempt({ birth_date: date }), 400, 'INVALID_BIRTH_DATE');
    });
  }

  it('rechaza una fecha de nacimiento futura', async () => {
    await rejects(attempt({ birth_date: '2999-01-01' }), 400, 'INVALID_BIRTH_DATE');
  });

  it('un correo ya registrado responde 409 EMAIL_ALREADY_REGISTERED', async () => {
    fake.setHandler((op) => (op.kind === 'select' && op.table === 'users' ? [{ id: 1n }] : []));
    await rejects(attempt({}), 409, 'EMAIL_ALREADY_REGISTERED');
    assert.equal(fake.count('insert', 'users'), 0);
  });

  it('si el rol cliente no existe responde 500 CLIENT_ROLE_NOT_FOUND', async () => {
    fake.setHandler(() => []);
    await rejects(attempt({}), 500, 'CLIENT_ROLE_NOT_FOUND');
  });
});

describe('Verificación de correo: validación de entradas', () => {
  let fake: FakeDb;
  beforeEach(() => {
    fake = installFakeDb(() => []);
  });
  afterEach(() => fake.restore());

  it('verifyEmail rechaza correo o código ausentes o de tipo incorrecto', async () => {
    await rejects(verifyEmail(undefined as never, '123456'), 400, 'INVALID_INPUT');
    await rejects(verifyEmail('a@fixora.test', undefined as never), 400, 'INVALID_INPUT');
    await rejects(verifyEmail('a@fixora.test', 123456 as never), 400, 'INVALID_INPUT');
    assert.equal(fake.operations.length, 0);
  });

  it('verifyEmail rechaza códigos que no son de 6 dígitos', async () => {
    for (const code of ['12345', '1234567', 'abcdef', '12 456']) {
      await rejects(verifyEmail('a@fixora.test', code), 400, 'INVALID_CODE_FORMAT');
    }
    assert.equal(fake.operations.length, 0);
  });

  it('resendVerificationCode rechaza un correo ausente o vacío', async () => {
    await rejects(resendVerificationCode(undefined as never), 400, 'INVALID_EMAIL');
    await rejects(resendVerificationCode('   '), 400, 'INVALID_EMAIL');
  });

  it('resendVerificationCode no revela si el correo existe: responde igual', async () => {
    const result = await resendVerificationCode('nadie@fixora.test');
    assert.match(result.message, /Si existe una cuenta pendiente/);
  });
});
