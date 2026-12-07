import '../../../tests/helpers/test-env.ts';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import {
  PasswordRecoveryError,
  requestPasswordRecovery,
  resetPassword,
} from '../password-recovery.service.ts';
import { login, AuthError } from '../auth.service.ts';
import { AuthWorld, type WorldUser } from '../../../tests/helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../../../tests/helpers/fake-db.ts';
import { installFakeRedis, type FakeRedis } from '../../../tests/helpers/fake-redis.ts';
import { captureMail, type MailCapture } from '../../../tests/helpers/mail.ts';
import { setCustomEmailSender } from '../email.service.ts';

/** El login sin verificación en dos pasos siempre trae tokens (API-85). */
function withTokens<T extends object>(result: T): Exclude<T, { mfa_required: true }> {
  assert.ok(!('mfa_required' in result), 'se esperaba un login sin verificación en dos pasos');
  return result as Exclude<T, { mfa_required: true }>;
}

const GENERIC =
  'Si el correo está registrado, recibirás instrucciones para recuperar tu contraseña.';
const NEW_PASSWORD = 'Nueva-Clave-456';

async function rejects(promise: Promise<unknown>, status: number, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof PasswordRecoveryError, 'debe ser PasswordRecoveryError');
    assert.equal(error.statusCode, status);
    assert.equal(error.code, code);
    return true;
  });
}

describe('Recuperación de contraseña (API-9)', () => {
  let world: AuthWorld;
  let fake: FakeDb;
  let redis: FakeRedis;
  let mail: MailCapture;
  let user: WorldUser & { password: string };

  beforeEach(async () => {
    mock.method(console, 'error', () => {});
    world = new AuthWorld();
    fake = installFakeDb(world.handler);
    redis = installFakeRedis();
    mail = captureMail();
    user = await world.addUser({ email: 'rosa@fixora.test' });
  });

  afterEach(() => {
    fake.restore();
    redis.restore();
    mail.restore();
    mock.restoreAll();
  });

  /** Llave de Redis donde queda el registro del código (no la de intentos, límite ni bloqueo). */
  const recoveryKey = () =>
    [...redis.store.keys()].find(
      (key) =>
        key.startsWith('fixora:password-recovery:') &&
        !key.includes(':rate:') &&
        !key.includes(':attempts:') &&
        !key.includes(':lock:'),
    )!;

  /** Pide el código y lo lee del correo enviado, como haría la persona usuaria. */
  async function requestCode(email = user.email): Promise<string> {
    await requestPasswordRecovery(email);
    const code = mail.lastCode(email);
    assert.ok(code, 'el correo debe traer un código de 6 dígitos');
    return code;
  }

  describe('solicitar el código', () => {
    it('para un correo registrado envía un correo con un código de 6 dígitos', async () => {
      const result = await requestPasswordRecovery('rosa@fixora.test');
      assert.equal(result.message, GENERIC);
      assert.equal(mail.sent.length, 1);
      assert.equal(mail.sent[0]!.to, 'rosa@fixora.test');
      assert.match(mail.lastCode('rosa@fixora.test')!, /^\d{6}$/);
    });

    it('para un correo NO registrado responde igual y no envía nada (sin enumeración de cuentas)', async () => {
      const known = await requestPasswordRecovery('rosa@fixora.test');
      const unknown = await requestPasswordRecovery('nadie@fixora.test');

      assert.deepEqual(unknown, known);
      assert.equal(mail.sent.length, 1, 'solo el correo registrado recibe mensaje');
      assert.equal(redis.keysMatching('password-recovery:attempts').length, 0);
    });

    it('guarda en Redis solo el hash del código, nunca el código', async () => {
      const code = await requestCode();
      const stored = [...redis.store.entries()]
        .filter(([key]) => key.startsWith('fixora:password-recovery:') && !key.includes(':rate:'))
        .map(([, value]) => value)
        .join('|');

      assert.ok(stored.includes('codeHash'));
      assert.ok(!stored.includes(code), 'el código en claro no debe estar en Redis');
    });

    it('las llaves de Redis no contienen el correo en claro', async () => {
      await requestCode();
      for (const key of redis.store.keys()) assert.ok(!key.includes('rosa@fixora.test'), key);
    });

    it('una segunda solicitud dentro del minuto no manda otro correo', async () => {
      await requestPasswordRecovery(user.email);
      const again = await requestPasswordRecovery(user.email);
      assert.equal(again.message, GENERIC);
      assert.equal(mail.sent.length, 1);
    });

    it('normaliza mayúsculas y espacios del correo', async () => {
      await requestPasswordRecovery('  ROSA@Fixora.TEST ');
      assert.equal(mail.sent.length, 1);
    });

    for (const bad of [
      '',
      '   ',
      'sin-arroba',
      'a@b',
      'a b@c.com',
      `${'x'.repeat(250)}@a.com`,
      42,
      null,
      undefined,
    ]) {
      it(`rechaza un correo inválido: ${JSON.stringify(bad)}`, async () => {
        await rejects(requestPasswordRecovery(bad as never), 400, 'INVALID_EMAIL');
        assert.equal(mail.sent.length, 0);
      });
    }

    it('con Redis caído responde 503 RECOVERY_SERVICE_UNAVAILABLE', async () => {
      redis.setReady(false);
      await rejects(requestPasswordRecovery(user.email), 503, 'RECOVERY_SERVICE_UNAVAILABLE');
    });

    it('si falla el envío del correo limpia el código y avisa con 503', async () => {
      setCustomEmailSender(async () => ({ error: 'resend caído' }));

      await rejects(requestPasswordRecovery(user.email), 503, 'RECOVERY_EMAIL_FAILED');
      assert.equal(redis.store.size, 0, 'no debe quedar un código que nadie recibió');
    });
  });

  describe('restablecer la contraseña', () => {
    it('con el código correcto cambia la contraseña', async () => {
      const code = await requestCode();
      const result = await resetPassword(user.email, code, NEW_PASSWORD);
      assert.equal(result.message, 'Contraseña restablecida correctamente.');

      const session = withTokens(await login(user.email, NEW_PASSWORD));
      assert.ok(session.tokens.accessToken);
      await assert.rejects(
        login(user.email, user.password),
        (e: AuthError) => e.statusCode === 401,
      );
    });

    it('guarda la contraseña nueva con bcrypt, no en claro', async () => {
      const code = await requestCode();
      await resetPassword(user.email, code, NEW_PASSWORD);
      assert.match(user.password_hash, /^\$2[aby]\$\d\d\$/);
      assert.ok(!user.password_hash.includes(NEW_PASSWORD));
    });

    it('revoca todas las sesiones abiertas del usuario', async () => {
      const a = withTokens(await login(user.email, user.password));
      const b = withTokens(await login(user.email, user.password));
      assert.ok(a && b);
      const code = await requestCode();
      await resetPassword(user.email, code, NEW_PASSWORD);

      assert.equal(world.sessions.length, 2);
      assert.ok(world.sessions.every((session) => session.revoked));
    });

    it('también quita el bloqueo por intentos fallidos', async () => {
      user.failed_attempts = 4;
      user.locked_until = new Date(Date.now() + 600_000);
      const code = await requestCode();
      await resetPassword(user.email, code, NEW_PASSWORD);
      assert.equal(user.failed_attempts, 0);
      assert.equal(user.locked_until, null);
    });

    it('el código es de un solo uso', async () => {
      const code = await requestCode();
      await resetPassword(user.email, code, NEW_PASSWORD);
      await rejects(
        resetPassword(user.email, code, 'Otra-Clave-789'),
        400,
        'RECOVERY_CODE_EXPIRED',
      );
    });

    it('libera el bloqueo de concurrencia al terminar', async () => {
      const code = await requestCode();
      await resetPassword(user.email, code, NEW_PASSWORD);
      assert.equal(redis.keysMatching(':lock:').length, 0);
    });

    it('un código incorrecto se rechaza y no cambia la contraseña', async () => {
      const code = await requestCode();
      const wrong = code === '000000' ? '111111' : '000000';
      await rejects(resetPassword(user.email, wrong, NEW_PASSWORD), 400, 'INVALID_RECOVERY_CODE');
      withTokens(await login(user.email, user.password));
    });

    it('un código que expiró se rechaza', async () => {
      const code = await requestCode();
      redis.expire(recoveryKey());
      await rejects(resetPassword(user.email, code, NEW_PASSWORD), 400, 'RECOVERY_CODE_EXPIRED');
    });

    it('sin haber pedido un código no se puede restablecer', async () => {
      await rejects(
        resetPassword(user.email, '123456', NEW_PASSWORD),
        400,
        'RECOVERY_CODE_EXPIRED',
      );
    });

    it('al quinto intento fallido bloquea el código aunque después se acierte', async () => {
      const code = await requestCode();
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 1; i <= 4; i++) {
        await rejects(resetPassword(user.email, wrong, NEW_PASSWORD), 400, 'INVALID_RECOVERY_CODE');
      }
      await rejects(
        resetPassword(user.email, wrong, NEW_PASSWORD),
        429,
        'RECOVERY_ATTEMPTS_EXCEEDED',
      );
      await rejects(resetPassword(user.email, code, NEW_PASSWORD), 400, 'RECOVERY_CODE_EXPIRED');
      withTokens(await login(user.email, user.password));
    });

    it('un código emitido para una cuenta no sirve para otra', async () => {
      const other = await world.addUser({ email: 'otra@fixora.test' });
      const codeOfRosa = await requestCode('rosa@fixora.test');
      await requestPasswordRecovery(other.email);

      await rejects(
        resetPassword(other.email, codeOfRosa, NEW_PASSWORD),
        400,
        'INVALID_RECOVERY_CODE',
      );
    });

    for (const bad of ['12345', '1234567', 'abcdef', '12 345', '١٢٣٤٥٦', '', 123456, null]) {
      it(`el código debe ser de exactamente 6 dígitos: ${JSON.stringify(bad)}`, async () => {
        await rejects(
          resetPassword(user.email, bad as never, NEW_PASSWORD),
          400,
          'INVALID_RECOVERY_CODE',
        );
      });
    }

    for (const [label, password] of [
      ['muy corta (7)', 'Corta-1'],
      ['más de 72 bytes', 'a'.repeat(73)],
      ['más de 72 bytes con caracteres multibyte', 'ñ'.repeat(37)],
      ['no es texto', 12345678],
    ] as const) {
      it(`rechaza una contraseña ${label}`, async () => {
        await rejects(
          resetPassword(user.email, '123456', password as never),
          400,
          'INVALID_PASSWORD',
        );
      });
    }

    it('acepta una contraseña de exactamente 72 bytes', async () => {
      const code = await requestCode();
      await resetPassword(user.email, code, 'a'.repeat(72));
      assert.ok(await login(user.email, 'a'.repeat(72)));
    });

    it('no permite reutilizar la contraseña actual', async () => {
      const code = await requestCode();
      await rejects(resetPassword(user.email, code, user.password), 400, 'PASSWORD_REUSED');
    });

    it('rechaza una segunda solicitud simultánea con 409 RECOVERY_IN_PROGRESS', async () => {
      const code = await requestCode();
      const lockKey = recoveryKey().replace('password-recovery:', 'password-recovery:lock:');
      redis.store.set(lockKey, 'otro-proceso');

      await rejects(resetPassword(user.email, code, NEW_PASSWORD), 409, 'RECOVERY_IN_PROGRESS');
      assert.equal(redis.store.get(lockKey), 'otro-proceso', 'no debe borrar un bloqueo ajeno');
    });

    it('un registro corrupto en Redis se descarta', async () => {
      await requestCode();
      const key = recoveryKey();
      redis.store.set(key, '{no es json');
      await rejects(
        resetPassword(user.email, '123456', NEW_PASSWORD),
        400,
        'INVALID_RECOVERY_CODE',
      );
      assert.equal(redis.store.has(key), false);
    });

    it('con Redis caído responde 503', async () => {
      redis.setReady(false);
      await rejects(
        resetPassword(user.email, '123456', NEW_PASSWORD),
        503,
        'RECOVERY_SERVICE_UNAVAILABLE',
      );
    });
  });
});
