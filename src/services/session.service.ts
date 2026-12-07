import { and, desc, eq, gt, ne } from 'drizzle-orm';
import { db } from '../config/database.ts';
import { sessions } from '../database/schema/tables.ts';
import { BadRequestError, NotFoundError } from '../errors/app-error.ts';
import { describeDevice, parseSessionId } from '../utils/session-device.ts';

/**
 * Sesiones activas de la cuenta (API-83): las que no se cerraron ni vencieron. La actual va
 * primero y el resto de la más reciente a la más antigua.
 */
export async function listMySessions(userId: bigint, currentSessionId: string) {
  const rows = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.user_id, userId),
        eq(sessions.revoked, false),
        gt(sessions.expires_at, new Date()),
      ),
    )
    .orderBy(desc(sessions.last_used_at));

  return rows
    .map((row) => {
      const { device, platform } = describeDevice(row.device_name, row.user_agent);
      return {
        id: row.id,
        device,
        platform,
        ip_address: row.ip_address,
        created_at: row.created_at.toISOString(),
        last_used_at: row.last_used_at.toISOString(),
        expires_at: row.expires_at.toISOString(),
        current: row.id === currentSessionId,
      };
    })
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Cierra una sesión de otro dispositivo. La actual se cierra con POST /api/auth/logout. */
export async function revokeMySession(userId: bigint, currentSessionId: string, rawId: unknown) {
  const sessionId = parseSessionId(rawId);
  if (sessionId === currentSessionId) {
    throw new BadRequestError(
      'Esta es la sesión que estás usando. Para cerrarla usa «Cerrar sesión».',
      'CANNOT_REVOKE_CURRENT_SESSION',
    );
  }

  const updated = await db
    .update(sessions)
    .set({ revoked: true })
    .where(
      and(eq(sessions.id, sessionId), eq(sessions.user_id, userId), eq(sessions.revoked, false)),
    )
    .returning({ id: sessions.id });

  if (!updated.length) throw new NotFoundError('La sesión no existe o ya estaba cerrada.');
  return { id: sessionId, revoked: true };
}

/** Cierra todas las sesiones de la cuenta menos la actual. */
export async function revokeOtherSessions(userId: bigint, currentSessionId: string) {
  const updated = await db
    .update(sessions)
    .set({ revoked: true })
    .where(
      and(
        eq(sessions.user_id, userId),
        eq(sessions.revoked, false),
        ne(sessions.id, currentSessionId),
      ),
    )
    .returning({ id: sessions.id });

  return { revoked: updated.length };
}
