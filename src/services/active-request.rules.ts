import { and, eq, inArray } from 'drizzle-orm';

import { db } from '../config/database.ts';
import { request_dispatches, service_requests } from '../database/schema/tables.ts';
import { ConflictError } from '../errors/app-error.ts';

/**
 * API-71: el cliente no pide otra solicitud inmediata (ni una emergencia) mientras ya tiene una en
 * marcha. Las citas para otro momento sí se pueden agendar, aunque tenga un servicio activo.
 */
export const ACTIVE_SERVICE_IN_PROGRESS = 'ACTIVE_SERVICE_IN_PROGRESS';

/** Los estados que pueden frenar una inmediata; `en_curso` es el nombre anterior de `en_camino`. */
const CANDIDATE_STATUSES = ['pendiente', 'aceptada', 'en_curso', 'en_camino', 'llegado'] as const;

export interface ClientRequestSnapshot {
  id: string;
  status: string;
  scheduledAt: Date | null;
  expiresAt: Date | null;
  isEmergency: boolean;
  /** Algún técnico ya la rechazó (en una normal eso basta: va a un solo negocio). */
  rejected: boolean;
}

/**
 * La solicitud que impide pedir otra inmediata, o null. Cuenta:
 * - un técnico en camino o en el domicilio, sea inmediata o una cita que ya empezó;
 * - una inmediata aceptada que todavía no sale;
 * - una inmediata que sigue esperando respuesta, salvo que el proveedor ya la rechazó (el cliente
 *   tiene que poder mandarla a otro) o que ya venció.
 */
export function blockingRequest(
  requests: ClientRequestSnapshot[],
  now = new Date(),
): ClientRequestSnapshot | null {
  return (
    requests.find((request) => {
      if (['en_curso', 'en_camino', 'llegado'].includes(request.status)) return true;
      if (request.scheduledAt) return false;
      if (request.status === 'aceptada') return true;
      if (request.status !== 'pendiente') return false;
      if (request.expiresAt && request.expiresAt <= now) return false;
      return request.isEmergency || !request.rejected;
    }) ?? null
  );
}

/** Responde 409 si el cliente ya tiene una solicitud inmediata en marcha. */
export async function assertNoActiveImmediate(clientId: bigint): Promise<void> {
  const rows = await db
    .select({
      id: service_requests.UniqueID,
      status: service_requests.status,
      scheduledAt: service_requests.scheduled_at,
      expiresAt: service_requests.expires_at,
      isEmergency: service_requests.is_emergency,
    })
    .from(service_requests)
    .where(
      and(
        eq(service_requests.client_id, clientId),
        inArray(service_requests.status, [...CANDIDATE_STATUSES]),
      ),
    );
  if (!rows.length) return;

  const rejectedRows = await db
    .select({ requestId: request_dispatches.request_id })
    .from(request_dispatches)
    .where(
      and(
        inArray(
          request_dispatches.request_id,
          rows.map((row) => row.id),
        ),
        eq(request_dispatches.response, 'rechazo'),
      ),
    );
  const rejected = new Set(rejectedRows.map((row) => row.requestId.toString()));

  const blocking = blockingRequest(
    rows.map((row) => ({
      id: row.id.toString(),
      status: row.status,
      scheduledAt: row.scheduledAt,
      expiresAt: row.expiresAt,
      isEmergency: row.isEmergency,
      rejected: rejected.has(row.id.toString()),
    })),
  );
  if (!blocking) return;

  throw new ConflictError(
    `Ya tienes un servicio en curso (#${blocking.id}). Puedes pedir otro cuando termine, o agendar una cita para otro momento.`,
    ACTIVE_SERVICE_IN_PROGRESS,
  );
}
