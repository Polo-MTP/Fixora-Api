/**
 * Cálculo de los horarios libres para agendar una cita. Se separó de la creación de solicitudes
 * para calcular varios días con una sola consulta a la base (API-80) y poder probarlo sin ella.
 */

export const SLOT_INTERVAL_MINUTES = 30;
/** Días que se ofrecen para agendar (la tira de días de la app). */
export const AVAILABILITY_DAYS_DEFAULT = 14;
export const AVAILABILITY_DAYS_MAX = 31;

export interface TimeRange {
  start: Date;
  end: Date;
}

export interface EmployeeBlock {
  employeeId: bigint;
  start: Date;
  end: Date;
}

export interface Booking {
  employeeId: bigint | null;
  start: Date | null;
  end: Date | null;
  categoryId: bigint;
}

export interface SlotInputs {
  /** Tramos del horario de ese día, ya en UTC. */
  ranges: TimeRange[];
  durationMinutes: number;
  employeeIds: bigint[];
  blocks: EmployeeBlock[];
  bookings: Booking[];
  /** Duración de cada categoría de la sucursal, para las citas que no guardan su fin. */
  durationByCategory: Map<string, number>;
  now: number;
}

export interface FreeSlot {
  starts_at: string;
  ends_at: string;
}

/**
 * Horarios de [durationMinutes] que caben en el horario, cada 30 minutos, que todavía no pasan y
 * en los que al menos un técnico no tiene un bloqueo ni otra cita encimada.
 */
export function freeSlots(inputs: SlotInputs): FreeSlot[] {
  const { ranges, durationMinutes, employeeIds, blocks, bookings, durationByCategory, now } =
    inputs;
  const duration = durationMinutes * 60_000;
  const interval = SLOT_INTERVAL_MINUTES * 60_000;
  const slots = new Map<number, FreeSlot>();

  for (const range of ranges) {
    for (
      let startMs = range.start.getTime();
      startMs + duration <= range.end.getTime();
      startMs += interval
    ) {
      if (startMs <= now) continue;
      const endMs = startMs + duration;
      const freeEmployee = employeeIds.some((employeeId) => {
        const hasBlock = blocks.some(
          (block) =>
            block.employeeId === employeeId &&
            block.start.getTime() < endMs &&
            block.end.getTime() > startMs,
        );
        if (hasBlock) return false;
        return !bookings.some((booking) => {
          if (booking.employeeId !== employeeId || !booking.start) return false;
          const bookingDuration = durationByCategory.get(booking.categoryId.toString()) ?? 60;
          const bookingEnd =
            booking.end ?? new Date(booking.start.getTime() + bookingDuration * 60_000);
          return booking.start.getTime() < endMs && bookingEnd.getTime() > startMs;
        });
      });
      if (freeEmployee)
        slots.set(startMs, {
          starts_at: new Date(startMs).toISOString(),
          ends_at: new Date(endMs).toISOString(),
        });
    }
  }
  return [...slots.values()].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

/** Valida `days` del query: sin valor, 14; si viene, un entero de 1 a 31. */
export function parseAvailabilityDays(raw: unknown): number | null {
  if (raw === undefined) return AVAILABILITY_DAYS_DEFAULT;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const days = Number(raw);
  return days >= 1 && days <= AVAILABILITY_DAYS_MAX ? days : null;
}
