import { and, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import { db } from '../config/database.ts';
import {
  branches,
  business,
  categories,
  employees,
  service_requests,
} from '../database/schema/tables.ts';
import { eventBus } from '../events/event-bus.ts';
import { AppointmentReminderEvent } from '../events/events/domain-events.ts';
import { APPOINTMENT_LEAD_MS } from './technician-busy.rules.ts';

const CHECK_INTERVAL_MS = 60 * 1000;

/** Estados de una cita aprobada que todavía no empieza. */
const WAITING_STATUSES = ['aceptada', 'agendada'] as const;

/**
 * API-78: si a esta cita le toca su recordatorio: aprobada, sin empezar, sin recordatorio y con su
 * hora dentro de la próxima hora (la misma hora desde la que se puede empezar, API-77).
 */
export function isReminderDue(
  request: { status: string; scheduledAt: Date | null; reminderSentAt: Date | null },
  now: Date,
): boolean {
  if (!request.scheduledAt || request.reminderSentAt) return false;
  if (!(WAITING_STATUSES as readonly string[]).includes(request.status)) return false;
  const left = request.scheduledAt.getTime() - now.getTime();
  return left > 0 && left <= APPOINTMENT_LEAD_MS;
}

/**
 * Manda los recordatorios que tocan. Marca `reminder_sent_at` en la misma consulta que las elige,
 * así que cada cita recibe uno solo aunque haya dos procesos o la API se reinicie. Regresa cuántos
 * mandó.
 */
export async function sendDueAppointmentReminders(now = new Date()): Promise<number> {
  const due = await db
    .update(service_requests)
    .set({ reminder_sent_at: now })
    .where(
      and(
        inArray(service_requests.status, [...WAITING_STATUSES]),
        isNull(service_requests.reminder_sent_at),
        gt(service_requests.scheduled_at, now),
        lte(service_requests.scheduled_at, new Date(now.getTime() + APPOINTMENT_LEAD_MS)),
      ),
    )
    .returning({
      id: service_requests.UniqueID,
      clientId: service_requests.client_id,
      employeeId: service_requests.employee_id,
      branchId: service_requests.branch_id,
      categoryId: service_requests.category_id,
      scheduledAt: service_requests.scheduled_at,
    });

  for (const request of due) {
    if (!request.scheduledAt) continue;
    const [category] = await db
      .select({ name: categories.name })
      .from(categories)
      .where(eq(categories.UniqueID, request.categoryId))
      .limit(1);
    const [branch] = request.branchId
      ? await db
          .select({ timezone: branches.timezone, businessName: business.name })
          .from(branches)
          .innerJoin(business, eq(branches.business_id, business.UniqueID))
          .where(eq(branches.UniqueID, request.branchId))
          .limit(1)
      : [];
    const [technician] = request.employeeId
      ? await db
          .select({ userId: employees.user_id })
          .from(employees)
          .where(eq(employees.UniqueID, request.employeeId))
          .limit(1)
      : [];

    await eventBus.notify(
      new AppointmentReminderEvent({
        requestId: request.id.toString(),
        clientId: request.clientId.toString(),
        technicianUserId: technician?.userId.toString() ?? null,
        startsAt: request.scheduledAt.toISOString(),
        timezone: branch?.timezone ?? 'America/Mexico_City',
        categoryName: category?.name ?? 'servicio',
        businessName: branch?.businessName ?? '',
      }),
    );
  }
  return due.length;
}

/** Revisa cada minuto si hay citas que recordar (API-78). */
export class AppointmentReminderService {
  private interval: ReturnType<typeof setInterval> | null = null;
  private running = false;

  start(): void {
    if (this.interval) return;
    this.interval = setInterval(() => void this.tick(), CHECK_INTERVAL_MS);
    (this.interval as unknown as { unref?: () => void }).unref?.();
    void this.tick();
    console.log('Worker de recordatorios de cita iniciado.');
  }

  stop(): void {
    if (this.interval) clearInterval(this.interval);
    this.interval = null;
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await sendDueAppointmentReminders();
    } catch (error) {
      console.error('Error al mandar recordatorios de cita:', error);
    } finally {
      this.running = false;
    }
  }
}

export const appointmentReminderService = new AppointmentReminderService();
