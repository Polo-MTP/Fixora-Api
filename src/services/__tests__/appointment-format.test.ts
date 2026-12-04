import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatAppointmentWindow } from '../../utils/timezone.ts';

describe('API-76: día y hora de la cita en el aviso', () => {
  it('se escribe en la hora local de la sucursal', () => {
    assert.equal(
      formatAppointmentWindow(
        new Date('2026-12-08T16:00:00Z'),
        new Date('2026-12-08T17:30:00Z'),
        'America/Monterrey',
      ),
      'mar 8 dic, de 10:00 a 11:30',
    );
  });

  it('respeta el cambio de día por la zona horaria', () => {
    // 02:00 UTC del 1 de enero son las 20:00 del 31 de diciembre en Torreón.
    assert.equal(
      formatAppointmentWindow(
        new Date('2027-01-01T02:00:00Z'),
        new Date('2027-01-01T03:00:00Z'),
        'America/Monterrey',
      ),
      'jue 31 dic, de 20:00 a 21:00',
    );
  });
});
