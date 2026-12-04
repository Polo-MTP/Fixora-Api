import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../config/database.ts';
import { employees, service_requests } from '../database/schema/tables.ts';

/** Estados en los que una solicitud puede tener ocupado a su técnico. */
const CANDIDATE_STATUSES = [
  'pendiente',
  'aceptada',
  'agendada',
  'en_camino',
  'en_curso',
  'llegado',
] as const;

/** Desde cuánto antes de una cita el técnico ya se considera ocupado con ella. */
export const APPOINTMENT_LEAD_MS = 60 * 60_000;

/** Duración que se supone para una cita que no guardó su fin. */
const DEFAULT_APPOINTMENT_MS = 60 * 60_000;

/**
 * Un servicio en marcha que empezó hace más de esto se quedó a medias (nadie lo terminó): ya no
 * ocupa al técnico para siempre.
 */
export const STALE_SERVICE_MS = 12 * 60 * 60_000;

export interface BusyCandidate {
  status: string;
  scheduledAt: Date | null;
  scheduledEnd: Date | null;
  expiresAt: Date | null;
  acceptedAt: Date | null;
  createdAt: Date | null;
}

/** Si el servicio empezó (su cita o su aceptación) hace más de [STALE_SERVICE_MS]. */
function isStale(request: BusyCandidate, now: Date): boolean {
  const started = request.scheduledAt ?? request.acceptedAt ?? request.createdAt;
  return started !== null && now.getTime() - started.getTime() > STALE_SERVICE_MS;
}

/**
 * API-75: si esta solicitud tiene ocupado a su técnico ahora. Antes cualquier cita agendada (aunque
 * fuera para la otra semana) lo sacaba de las emergencias. Ahora lo ocupa:
 * - un servicio en camino o en el domicilio;
 * - una solicitud inmediata aceptada, o pendiente y sin vencer;
 * - una cita que empieza dentro de la próxima hora o que todavía no termina.
 * Un servicio en marcha de hace más de 12 horas se quedó a medias y ya no cuenta.
 */
export function keepsTechnicianBusy(request: BusyCandidate, now: Date): boolean {
  switch (request.status) {
    case 'en_camino':
    case 'en_curso':
    case 'llegado':
      return !isStale(request, now);
    case 'pendiente':
      return !request.scheduledAt && (!request.expiresAt || request.expiresAt > now);
    case 'aceptada':
    case 'agendada': {
      if (!request.scheduledAt) return !isStale(request, now);
      const end =
        request.scheduledEnd ?? new Date(request.scheduledAt.getTime() + DEFAULT_APPOINTMENT_MS);
      return request.scheduledAt.getTime() - now.getTime() <= APPOINTMENT_LEAD_MS && end > now;
    }
    default:
      return false;
  }
}

export interface AttendingStaff {
  id: bigint;
  branchId: bigint;
}

/**
 * Sucursales con todos sus técnicos ocupados. Una sucursal sin técnicos que atiendan no cuenta
 * como ocupada (no hay a quién revisar).
 */
export function busyBranches(staff: AttendingStaff[], busyEmployeeIds: Set<string>): Set<string> {
  const freeByBranch = new Map<string, boolean>();
  for (const member of staff) {
    const branch = member.branchId.toString();
    const free = !busyEmployeeIds.has(member.id.toString());
    freeByBranch.set(branch, (freeByBranch.get(branch) ?? false) || free);
  }
  return new Set([...freeByBranch].filter(([, hasFree]) => !hasFree).map(([branch]) => branch));
}

/** Técnicos ocupados ahora entre [employeeIds]. */
export async function busyEmployeeIds(
  employeeIds: bigint[],
  now: Date = new Date(),
): Promise<Set<string>> {
  if (!employeeIds.length) return new Set();
  const rows = await db
    .select({
      employeeId: service_requests.employee_id,
      status: service_requests.status,
      scheduledAt: service_requests.scheduled_at,
      scheduledEnd: service_requests.scheduled_end,
      expiresAt: service_requests.expires_at,
      acceptedAt: service_requests.accepted_at,
      createdAt: service_requests.created_at,
    })
    .from(service_requests)
    .where(
      and(
        inArray(service_requests.employee_id, employeeIds),
        inArray(service_requests.status, [...CANDIDATE_STATUSES]),
      ),
    );
  return new Set(
    rows
      .filter((row) => row.employeeId !== null && keepsTechnicianBusy(row, now))
      .map((row) => row.employeeId!.toString()),
  );
}

/** Sucursales de [staff] (técnicos que atienden) con todos sus técnicos ocupados. */
export async function busyBranchIds(
  staff: AttendingStaff[],
  now: Date = new Date(),
): Promise<Set<string>> {
  if (!staff.length) return new Set();
  const busy = await busyEmployeeIds(
    staff.map((member) => member.id),
    now,
  );
  return busyBranches(staff, busy);
}

/** Si la sucursal tiene técnicos que atienden y todos están ocupados. */
export async function isBranchBusy(branchId: bigint, now: Date = new Date()): Promise<boolean> {
  const staff = await db
    .select({ id: employees.UniqueID, branchId: employees.branch_id })
    .from(employees)
    .where(
      and(
        eq(employees.branch_id, branchId),
        eq(employees.active, true),
        eq(employees.can_attend, true),
      ),
    );
  return (await busyBranchIds(staff, now)).has(branchId.toString());
}
