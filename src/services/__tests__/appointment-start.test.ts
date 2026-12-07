import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { appointmentStartAvailableAt, canStartAppointment } from '../appointment-start.rules.ts';
import { formatAppointmentStart, utcToLocal } from '../../utils/timezone.ts';

describe('API-77: la cita se empieza desde una hora antes', () => {
  const scheduledAt = new Date('2026-12-08T16:00:00Z');

  it('antes de la hora previa no se puede; desde ahí sí', () => {
    assert.equal(canStartAppointment(scheduledAt, new Date('2026-12-07T16:00:00Z')), false);
    assert.equal(canStartAppointment(scheduledAt, new Date('2026-12-08T14:59:59Z')), false);
    assert.equal(canStartAppointment(scheduledAt, new Date('2026-12-08T15:00:00Z')), true);
    // Ya pasó la hora y no la empezó: sí puede.
    assert.equal(canStartAppointment(scheduledAt, new Date('2026-12-08T17:00:00Z')), true);
  });

  it('una solicitud sin cita se empieza cuando sea', () => {
    assert.equal(canStartAppointment(null, new Date('2026-12-08T00:00:00Z')), true);
  });

  it('el mensaje dice el día de la cita y desde qué hora', () => {
    assert.equal(formatAppointmentStart(scheduledAt, 'America/Monterrey'), 'mar 8 dic a las 10:00');
    assert.equal(
      utcToLocal(appointmentStartAvailableAt(scheduledAt), 'America/Monterrey').time,
      '09:00',
    );
  });
});
