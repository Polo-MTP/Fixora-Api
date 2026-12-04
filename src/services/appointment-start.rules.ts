import { APPOINTMENT_LEAD_MS } from './technician-busy.rules.ts';

/**
 * API-77: una cita se puede empezar (pasar a «en camino») desde una hora antes de su hora; antes
 * no, para que el técnico no la empiece por error días antes. Es el mismo margen con el que la
 * cita ya lo cuenta como ocupado (API-75).
 */
export function appointmentStartAvailableAt(scheduledAt: Date): Date {
  return new Date(scheduledAt.getTime() - APPOINTMENT_LEAD_MS);
}

/** Si ya se puede empezar; una solicitud sin cita siempre. */
export function canStartAppointment(scheduledAt: Date | null, now: Date): boolean {
  return !scheduledAt || now.getTime() >= appointmentStartAvailableAt(scheduledAt).getTime();
}
