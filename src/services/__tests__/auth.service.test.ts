import '../../../tests/helpers/test-env.ts';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';

import { AuthError, login, logout, refreshSession } from '../auth.service.ts';
import { AuthWorld } from '../../../tests/helpers/auth-world.ts';
import { installFakeDb, type FakeDb } from '../../../tests/helpers/fake-db.ts';

/** El login sin verificación en dos pasos siempre trae tokens (API-85). */
function withTokens<T extends object>(result: T): Exclude<T, { mfa_required: true }> {
  assert.ok(!('mfa_required' in result), 'se esperaba un login sin verificación en dos pasos');
  return result as Exclude<T, { mfa_required: true }>;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

async function rejectsWith(promise: Promise<unknown>, status: number, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof AuthError, 'debe ser un AuthError');
    assert.equal(error.statusCode, status);
    assert.equal(error.code, code);
    return true;
  });
}

describe('auth.service', () => {
  let world: AuthWorld;
  let fake: FakeDb;

  beforeEach(() => {
    world = new AuthWorld();
    fake = installFakeDb(world.handler);
  });
  afterEach(() => fake.restore());

  describe('login', () => {
    it('con credenciales correctas devuelve usuario y tokens, y guarda la sesión', async () => {
      const user = await world.addUser({ email: 'ana@fixora.test', role: 'cliente' });
      const result = withTokens(await login('ANA@Fixora.test ', user.password));

      assert.equal(result.message, 'Inicio de sesión exitoso.');
      assert.deepEqual(result.user, {
        id: user.UniqueID.toString(),
        email: 'ana@fixora.test',
        role: 'cliente',
        status: 'activo',
      });
      assert.equal(result.tokens.tokenType, 'Bearer');
      assert.equal(result.tokens.expiresIn, '15m');
      assert.equal(world.sessions.length, 1);
    });

    it('el access token lleva sub, rol, sid, tipo, emisor y audiencia correctos', async () => {
      const user = await world.addUser({ role: 'administrador' });
      const { tokens } = withTokens(await login(user.email, user.password));
      const payload = jwt.verify(
        tokens.accessToken,
        process.env.JWT_ACCESS_SECRET!,
      ) as jwt.JwtPayload;

      assert.equal(payload.sub, user.UniqueID.toString());
      assert.equal(payload.role, 'administrador');
      assert.equal(payload.type, 'access');
      assert.equal(payload.iss, 'fixora-api');
      assert.equal(payload.aud, 'fixora-client');
      assert.equal(payload.sid, world.sessions[0]!.id);
      assert.equal(payload.scope, undefined);
      assert.ok(payload.exp! - payload.iat! <= 15 * 60);
    });

    it('el refresh token se firma con otro secreto y dura 7 días', async () => {
      const user = await world.addUser();
      const { tokens } = withTokens(await login(user.email, user.password));

      assert.throws(() => jwt.verify(tokens.refreshToken, process.env.JWT_ACCESS_SECRET!));
      const payload = jwt.verify(
        tokens.refreshToken,
        process.env.JWT_REFRESH_SECRET!,
      ) as jwt.JwtPayload;
      assert.equal(payload.type, 'refresh');
      assert.equal(payload.exp! - payload.iat!, 7 * 24 * 3600);
    });

    it('en la base solo se guarda el hash del refresh token, nunca el token', async () => {
      const user = await world.addUser();
      const { tokens } = withTokens(await login(user.email, user.password));
      const stored = world.sessions[0]!;

      assert.equal(stored.refresh_hash, sha256(tokens.refreshToken));
      assert.notEqual(stored.refresh_hash, tokens.refreshToken);
      assert.ok(
        !JSON.stringify(fake.operations, (_k, v) =>
          typeof v === 'bigint' ? String(v) : v,
        ).includes(tokens.refreshToken),
      );
    });

    it('cada inicio de sesión crea una sesión distinta', async () => {
      const user = await world.addUser();
      withTokens(await login(user.email, user.password));
      withTokens(await login(user.email, user.password));
      assert.equal(world.sessions.length, 2);
      assert.notEqual(world.sessions[0]!.id, world.sessions[1]!.id);
    });

    it('reinicia el contador de intentos fallidos al acertar', async () => {
      const user = await world.addUser({ failedAttempts: 3 });
      withTokens(await login(user.email, user.password));
      assert.equal(user.failed_attempts, 0);
      assert.equal(user.locked_until, null);
    });

    for (const [email, password] of [
      ['', 'x'],
      ['   ', 'x'],
      ['a@b.c', ''],
      [undefined, 'x'],
      ['a@b.c', undefined],
      [123, 'x'],
      [{ $ne: null }, 'x'],
    ] as const) {
      it(`rechaza entradas vacías o de tipo incorrecto: ${JSON.stringify([email, password])}`, async () => {
        await rejectsWith(login(email as never, password as never), 400, 'INVALID_CREDENTIALS');
        assert.equal(fake.operations.length, 0, 'no debe consultar la base de datos');
      });
    }

    it('un correo inexistente recibe el mismo error que una contraseña incorrecta', async () => {
      const user = await world.addUser();
      const unknown = await login('nadie@fixora.test', 'Cualquiera123').catch((e: AuthError) => e);
      const wrong = await login(user.email, 'Equivocada123').catch((e: AuthError) => e);

      assert.ok(unknown instanceof AuthError && wrong instanceof AuthError);
      assert.equal(unknown.statusCode, 401);
      assert.equal(wrong.statusCode, 401);
      assert.equal(unknown.code, wrong.code);
      assert.equal(unknown.message, wrong.message, 'no debe revelar si el correo existe');
    });

    it('cada contraseña incorrecta suma un intento fallido', async () => {
      const user = await world.addUser();
      await rejectsWith(login(user.email, 'mal-1'), 401, 'INVALID_CREDENTIALS');
      await rejectsWith(login(user.email, 'mal-2'), 401, 'INVALID_CREDENTIALS');
      assert.equal(user.failed_attempts, 2);
      assert.equal(world.sessions.length, 0);
    });

    it('al quinto intento fallido bloquea la cuenta 15 minutos', async () => {
      const user = await world.addUser();
      for (let i = 1; i <= 4; i++)
        await rejectsWith(login(user.email, `mal-${i}`), 401, 'INVALID_CREDENTIALS');
      await rejectsWith(login(user.email, 'mal-5'), 423, 'ACCOUNT_TEMPORARILY_LOCKED');

      assert.ok(user.locked_until, 'debe quedar locked_until');
      const minutes = (user.locked_until!.getTime() - Date.now()) / 60_000;
      assert.ok(minutes > 14 && minutes <= 15, `bloqueo de ~15 min, fueron ${minutes.toFixed(1)}`);
      assert.equal(user.failed_attempts, 0);
    });

    it('con la cuenta bloqueada ni la contraseña correcta entra', async () => {
      const user = await world.addUser({ lockedUntil: new Date(Date.now() + 600_000) });
      await rejectsWith(login(user.email, user.password), 423, 'ACCOUNT_TEMPORARILY_LOCKED');
      assert.equal(world.sessions.length, 0);
    });

    it('un bloqueo ya vencido se limpia y permite entrar', async () => {
      const user = await world.addUser({
        lockedUntil: new Date(Date.now() - 1000),
        failedAttempts: 4,
      });
      const result = withTokens(await login(user.email, user.password));
      assert.ok(result.tokens.accessToken);
      assert.equal(user.locked_until, null);
      assert.equal(user.failed_attempts, 0);
    });

    for (const [state, fragment] of [
      ['por_verificar', 'verificación'],
      ['bloqueada', 'bloqueada'],
      ['suspendido', 'suspendida'],
      ['inactivo', 'inactiva'],
    ] as const) {
      it(`cuenta «${state}» → 403 ACCOUNT_NOT_ACTIVE (con contraseña correcta)`, async () => {
        const user = await world.addUser({ state });
        await assert.rejects(login(user.email, user.password), (error: AuthError) => {
          assert.equal(error.statusCode, 403);
          assert.equal(error.code, 'ACCOUNT_NOT_ACTIVE');
          assert.match(error.message, new RegExp(fragment));
          return true;
        });
        assert.equal(world.sessions.length, 0);
      });
    }

    it('rol desactivado → 403 ROLE_INACTIVE', async () => {
      const user = await world.addUser({ roleActive: false });
      await rejectsWith(login(user.email, user.password), 403, 'ROLE_INACTIVE');
    });

    it('un cliente por_aprobar no puede iniciar sesión', async () => {
      const user = await world.addUser({ role: 'cliente', state: 'por_aprobar' });
      await rejectsWith(login(user.email, user.password), 403, 'ACCOUNT_NOT_ACTIVE');
    });

    it('un proveedor por_aprobar recibe tokens con alcance limitado supplier_application', async () => {
      const user = await world.addUser({ role: 'proveedor', state: 'por_aprobar' });
      const { tokens, user: publicUser } = withTokens(await login(user.email, user.password));
      const access = jwt.verify(
        tokens.accessToken,
        process.env.JWT_ACCESS_SECRET!,
      ) as jwt.JwtPayload;
      const refresh = jwt.verify(
        tokens.refreshToken,
        process.env.JWT_REFRESH_SECRET!,
      ) as jwt.JwtPayload;

      assert.equal(access.scope, 'supplier_application');
      assert.equal(refresh.scope, 'supplier_application');
      assert.equal(publicUser.status, 'por_aprobar');
    });

    it('no expone el hash de la contraseña en la respuesta', async () => {
      const user = await world.addUser();
      const result = withTokens(await login(user.email, user.password));
      assert.ok(!JSON.stringify(result).includes(user.password_hash));
      assert.ok(!('password_hash' in result.user));
    });
  });

  describe('refreshSession', () => {
    async function session(options = {}) {
      const user = await world.addUser(options);
      const { tokens } = withTokens(await login(user.email, user.password));
      return { user, tokens };
    }

    it('devuelve tokens nuevos y rota el hash guardado', async () => {
      const { tokens } = await session();
      const before = world.sessions[0]!.refresh_hash;
      const renewed = await refreshSession(tokens.refreshToken);

      assert.equal(renewed.message, 'Sesión renovada correctamente.');
      assert.notEqual(renewed.tokens.refreshToken, tokens.refreshToken);
      assert.notEqual(world.sessions[0]!.refresh_hash, before);
      assert.equal(world.sessions[0]!.refresh_hash, sha256(renewed.tokens.refreshToken));
      assert.equal(world.sessions.length, 1, 'la sesión se conserva, no se crea otra');
    });

    it('el refresh token anterior deja de servir (rotación)', async () => {
      const { tokens } = await session();
      await refreshSession(tokens.refreshToken);
      await rejectsWith(refreshSession(tokens.refreshToken), 401, 'INVALID_SESSION');
    });

    it('dos refresh tokens emitidos en el mismo segundo son distintos (jti único)', async () => {
      const user = await world.addUser();
      const first = withTokens(await login(user.email, user.password));
      const second = withTokens(await login(user.email, user.password));
      assert.notEqual(first.tokens.refreshToken, second.tokens.refreshToken);
      const jti = (token: string) => (jwt.decode(token) as jwt.JwtPayload).jti;
      assert.ok(jti(first.tokens.refreshToken));
      assert.notEqual(jti(first.tokens.refreshToken), jti(second.tokens.refreshToken));
    });

    it('el nuevo refresh token sí sirve', async () => {
      const { tokens } = await session();
      const first = await refreshSession(tokens.refreshToken);
      const second = await refreshSession(first.tokens.refreshToken);
      assert.ok(second.tokens.accessToken);
    });

    it('un access token no se acepta como refresh token', async () => {
      const { tokens } = await session();
      await rejectsWith(refreshSession(tokens.accessToken), 401, 'INVALID_REFRESH_TOKEN');
    });

    it('un refresh token ajeno o falsificado se rechaza', async () => {
      await rejectsWith(refreshSession('no-es-un-jwt'), 401, 'INVALID_REFRESH_TOKEN');
      const forged = jwt.sign({ sub: '1', sid: 'x', type: 'refresh' }, 'otro-secreto-'.repeat(4), {
        issuer: 'fixora-api',
        audience: 'fixora-client',
      });
      await rejectsWith(refreshSession(forged), 401, 'INVALID_REFRESH_TOKEN');
    });

    it('un refresh token vencido se rechaza', async () => {
      const { user } = await session();
      const expired = jwt.sign(
        { sub: user.UniqueID.toString(), sid: world.sessions[0]!.id, type: 'refresh' },
        process.env.JWT_REFRESH_SECRET!,
        { issuer: 'fixora-api', audience: 'fixora-client', expiresIn: -10 },
      );
      await rejectsWith(refreshSession(expired), 401, 'INVALID_REFRESH_TOKEN');
    });

    it('con la sesión revocada no se puede renovar', async () => {
      const { tokens } = await session();
      world.sessions[0]!.revoked = true;
      await rejectsWith(refreshSession(tokens.refreshToken), 401, 'INVALID_SESSION');
    });

    it('con la sesión vencida en la base no se puede renovar', async () => {
      const { tokens } = await session();
      world.sessions[0]!.expires_at = new Date(Date.now() - 1000);
      await rejectsWith(refreshSession(tokens.refreshToken), 401, 'INVALID_SESSION');
    });

    it('si la cuenta se bloquea después del login, la renovación falla', async () => {
      const { user, tokens } = await session();
      user.state = 'bloqueada';
      await rejectsWith(refreshSession(tokens.refreshToken), 403, 'ACCOUNT_NOT_ACTIVE');
    });

    it('si otra petición ya rotó el token, la actualización condicionada falla (carrera)', async () => {
      const { tokens } = await session();
      // El SELECT ve la sesión válida, pero el UPDATE condicional ya no encuentra ese hash.
      const original = world.handler;
      fake.setHandler((op) => {
        if (op.kind === 'select' && op.fields.includes('session_id')) {
          const rows = original(op);
          world.sessions[0]!.refresh_hash = 'otro-hash-ya-rotado';
          return rows;
        }
        return original(op);
      });
      await rejectsWith(refreshSession(tokens.refreshToken), 401, 'INVALID_SESSION');
    });

    it('rechaza un token vacío con 400', async () => {
      await rejectsWith(refreshSession('   '), 400, 'REFRESH_TOKEN_REQUIRED');
      await rejectsWith(refreshSession(undefined as never), 400, 'REFRESH_TOKEN_REQUIRED');
    });

    it('conserva el alcance limitado del proveedor en revisión', async () => {
      const { tokens } = await session({ role: 'proveedor', state: 'por_aprobar' });
      const renewed = await refreshSession(tokens.refreshToken);
      const access = jwt.verify(
        renewed.tokens.accessToken,
        process.env.JWT_ACCESS_SECRET!,
      ) as jwt.JwtPayload;
      assert.equal(access.scope, 'supplier_application');
    });
  });

  describe('logout', () => {
    it('revoca la sesión del refresh token', async () => {
      const user = await world.addUser();
      const { tokens } = withTokens(await login(user.email, user.password));
      const result = await logout(tokens.refreshToken);

      assert.equal(result.message, 'Sesión cerrada correctamente.');
      assert.equal(world.sessions[0]!.revoked, true);
    });

    it('tras cerrar sesión el refresh token ya no renueva', async () => {
      const user = await world.addUser();
      const { tokens } = withTokens(await login(user.email, user.password));
      await logout(tokens.refreshToken);
      await rejectsWith(refreshSession(tokens.refreshToken), 401, 'INVALID_SESSION');
    });

    it('un refresh token inválido o un access token no cierran nada', async () => {
      const user = await world.addUser();
      const { tokens } = withTokens(await login(user.email, user.password));
      await rejectsWith(logout('basura'), 401, 'INVALID_REFRESH_TOKEN');
      await rejectsWith(logout(tokens.accessToken), 401, 'INVALID_REFRESH_TOKEN');
      assert.equal(world.sessions[0]!.revoked, false);
    });

    it('cerrar una sesión no afecta a las demás sesiones del mismo usuario', async () => {
      const user = await world.addUser();
      const first = withTokens(await login(user.email, user.password));
      const second = withTokens(await login(user.email, user.password));
      await logout(first.tokens.refreshToken);

      assert.equal(world.sessions[0]!.revoked, true);
      assert.equal(world.sessions[1]!.revoked, false);
      assert.ok(await refreshSession(second.tokens.refreshToken));
    });

    it('rechaza un token vacío con 400', async () => {
      await rejectsWith(logout(''), 400, 'REFRESH_TOKEN_REQUIRED');
    });
  });
});
