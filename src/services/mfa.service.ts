import bcrypt from 'bcryptjs';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { db } from '../config/database.ts';
import { mfa_recovery_codes, user_mfa, users } from '../database/schema/tables.ts';
import { BadRequestError, ConflictError } from '../errors/app-error.ts';
import { fieldCipher } from '../utils/field-encryption.ts';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from '../utils/totp.ts';

/**
 * Verificación en dos pasos (API-85). Flujo:
 * 1. `setup`: genera el secreto (todavía apagado) y el enlace para la app autenticadora.
 * 2. `enable`: el usuario escribe un código de la app; si coincide, se enciende y se entregan
 *    8 códigos de respaldo, que se muestran una sola vez.
 * 3. En cada inicio de sesión se pide un código de la app o uno de respaldo.
 */

function body(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestError('El cuerpo de la solicitud no es válido.', 'VALIDATION_ERROR');
  }
  return raw as Record<string, unknown>;
}

function codeFrom(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new BadRequestError('code es obligatorio.', 'VALIDATION_ERROR');
  }
  return value.trim();
}

async function assertPassword(userId: bigint, password: unknown): Promise<string> {
  if (typeof password !== 'string' || !password) {
    throw new BadRequestError('current_password es obligatorio.', 'VALIDATION_ERROR');
  }
  const [user] = await db
    .select({ email: users.email, passwordHash: users.password_hash })
    .from(users)
    .where(eq(users.UniqueID, userId))
    .limit(1);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new BadRequestError(
      'La contraseña actual es incorrecta.',
      'ACCOUNT_INCORRECT_CURRENT_PASSWORD',
    );
  }
  return user.email;
}

async function findMfa(userId: bigint) {
  const [row] = await db.select().from(user_mfa).where(eq(user_mfa.user_id, userId)).limit(1);
  return row;
}

export async function isMfaEnabled(userId: bigint): Promise<boolean> {
  return (await findMfa(userId))?.enabled === true;
}

/** GET /api/me/mfa */
export async function getMfaStatus(userId: bigint) {
  const row = await findMfa(userId);
  const codes = row?.enabled
    ? await db
        .select({ id: mfa_recovery_codes.UniqueID })
        .from(mfa_recovery_codes)
        .where(and(eq(mfa_recovery_codes.user_id, userId), isNull(mfa_recovery_codes.used_at)))
    : [];
  return {
    enabled: row?.enabled === true,
    enabled_at: row?.enabled_at ? row.enabled_at.toISOString() : null,
    recovery_codes_left: codes.length,
  };
}

/** POST /api/me/mfa/setup: pide la contraseña y entrega un secreto nuevo, todavía apagado. */
export async function setupMfa(userId: bigint, rawBody: unknown) {
  const input = body(rawBody);
  const email = await assertPassword(userId, input.current_password);
  if (await isMfaEnabled(userId)) {
    throw new ConflictError(
      'La verificación en dos pasos ya está activada.',
      'MFA_ALREADY_ENABLED',
    );
  }

  const secret = generateTotpSecret();
  const stored = fieldCipher().encrypt(secret);
  await db
    .insert(user_mfa)
    .values({ user_id: userId, secret: stored, enabled: false })
    .onConflictDoUpdate({
      target: user_mfa.user_id,
      set: { secret: stored, enabled: false, last_used_step: null, enabled_at: null },
    });

  return { secret, otpauth_url: otpauthUrl(email, secret) };
}

async function replaceRecoveryCodes(userId: bigint, tx: Pick<typeof db, 'insert' | 'delete'>) {
  const codes = generateRecoveryCodes();
  await tx.delete(mfa_recovery_codes).where(eq(mfa_recovery_codes.user_id, userId));
  await tx
    .insert(mfa_recovery_codes)
    .values(codes.map((code) => ({ user_id: userId, code_hash: hashRecoveryCode(code) })));
  return codes;
}

/** POST /api/me/mfa/enable: confirma con un código de la app y entrega los códigos de respaldo. */
export async function enableMfa(userId: bigint, rawBody: unknown) {
  const code = codeFrom(body(rawBody).code);
  const row = await findMfa(userId);
  if (!row) {
    throw new BadRequestError('Primero genera el código QR de la verificación.', 'MFA_NOT_SET_UP');
  }
  if (row.enabled) {
    throw new ConflictError(
      'La verificación en dos pasos ya está activada.',
      'MFA_ALREADY_ENABLED',
    );
  }

  const step = verifyTotp(fieldCipher().decrypt(row.secret), code, Date.now());
  if (step === null) {
    throw new BadRequestError('El código no es correcto.', 'INVALID_MFA_CODE');
  }

  const codes = await db.transaction(async (tx) => {
    await tx
      .update(user_mfa)
      .set({ enabled: true, enabled_at: new Date(), last_used_step: step })
      .where(eq(user_mfa.user_id, userId));
    return replaceRecoveryCodes(userId, tx);
  });

  return { enabled: true, recovery_codes: codes };
}

/**
 * Revisa un código de la app o de respaldo de una cuenta con la verificación activada.
 * Marca el código como usado, para que no sirva otra vez.
 */
export async function verifyMfaCode(
  userId: bigint,
  rawCode: string,
): Promise<'app' | 'respaldo' | null> {
  const row = await findMfa(userId);
  if (!row?.enabled) return null;
  const code = rawCode.trim();

  if (/^\d{6}$/.test(code)) {
    const step = verifyTotp(
      fieldCipher().decrypt(row.secret),
      code,
      Date.now(),
      row.last_used_step,
    );
    if (step === null) return null;
    // Condicional: si dos peticiones usan el mismo código a la vez, solo una gana.
    const updated = await db
      .update(user_mfa)
      .set({ last_used_step: step })
      .where(
        and(
          eq(user_mfa.user_id, userId),
          or(isNull(user_mfa.last_used_step), lt(user_mfa.last_used_step, step)),
        ),
      )
      .returning({ id: user_mfa.user_id });
    return updated.length ? 'app' : null;
  }

  if (looksLikeRecoveryCode(code)) {
    const used = await db
      .update(mfa_recovery_codes)
      .set({ used_at: new Date() })
      .where(
        and(
          eq(mfa_recovery_codes.user_id, userId),
          eq(mfa_recovery_codes.code_hash, hashRecoveryCode(code)),
          isNull(mfa_recovery_codes.used_at),
        ),
      )
      .returning({ id: mfa_recovery_codes.UniqueID });
    return used.length ? 'respaldo' : null;
  }

  return null;
}

/** POST /api/me/mfa/disable: pide la contraseña y un código vigente. */
export async function disableMfa(userId: bigint, rawBody: unknown) {
  const input = body(rawBody);
  await assertPassword(userId, input.current_password);
  if (!(await isMfaEnabled(userId))) {
    throw new BadRequestError('La verificación en dos pasos no está activada.', 'MFA_NOT_ENABLED');
  }
  if (!(await verifyMfaCode(userId, codeFrom(input.code)))) {
    throw new BadRequestError('El código no es correcto.', 'INVALID_MFA_CODE');
  }

  await db.transaction(async (tx) => {
    await tx.delete(mfa_recovery_codes).where(eq(mfa_recovery_codes.user_id, userId));
    await tx.delete(user_mfa).where(eq(user_mfa.user_id, userId));
  });
  return { enabled: false };
}
