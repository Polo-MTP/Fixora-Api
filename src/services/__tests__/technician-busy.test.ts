import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  APPOINTMENT_LEAD_MS,
  busyBranches,
  keepsTechnicianBusy,
} from '../technician-busy.rules.ts';

const now = new Date('2026-12-03T18:00:00Z');
const minutes = (value: number) => new Date(now.getTime() + value * 60_000);
const request = (
  status: string,
  scheduledAt: Date | null = null,
  extra: { scheduledEnd?: Date | null; expiresAt?: Date | null; acceptedAt?: Date | null } = {},
) => ({
  status,
  scheduledAt,
  scheduledEnd: extra.scheduledEnd ?? null,
  expiresAt: extra.expiresAt ?? null,
  acceptedAt: extra.acceptedAt ?? minutes(-20),
  createdAt: minutes(-25),
});

describe('API-75: cuándo un técnico está ocupado', () => {
  it('en camino o en el domicilio', () => {
    for (const status of ['en_camino', 'en_curso', 'llegado']) {
      assert.equal(keepsTechnicianBusy(request(status), now), true, status);
      // Una cita que ya empezó, aunque se aceptó hace días.
      assert.equal(
        keepsTechnicianBusy(
          request(status, minutes(-10), { acceptedAt: minutes(-3 * 24 * 60) }),
          now,
        ),
        true,
        status,
      );
    }
  });

  it('un servicio que se quedó a medias hace más de 12 horas ya no lo ocupa', () => {
    const stale = minutes(-13 * 60);
    assert.equal(keepsTechnicianBusy(request('llegado', null, { acceptedAt: stale }), now), false);
    assert.equal(keepsTechnicianBusy(request('aceptada', null, { acceptedAt: stale }), now), false);
    assert.equal(keepsTechnicianBusy(request('en_camino', stale), now), false);
  });

  it('una inmediata aceptada, o pendiente mientras no vence', () => {
    assert.equal(keepsTechnicianBusy(request('aceptada'), now), true);
    assert.equal(
      keepsTechnicianBusy(request('pendiente', null, { expiresAt: minutes(4) }), now),
      true,
    );
    assert.equal(
      keepsTechnicianBusy(request('pendiente', null, { expiresAt: minutes(-1) }), now),
      false,
    );
  });

  it('una cita agendada para otro día no lo ocupa (antes lo sacaba de las emergencias)', () => {
    assert.equal(keepsTechnicianBusy(request('agendada', minutes(7 * 24 * 60)), now), false);
    assert.equal(keepsTechnicianBusy(request('pendiente', minutes(2 * 24 * 60)), now), false);
  });

  it('una cita lo ocupa desde una hora antes hasta que termina', () => {
    const lead = APPOINTMENT_LEAD_MS / 60_000;
    assert.equal(keepsTechnicianBusy(request('agendada', minutes(lead + 1)), now), false);
    assert.equal(keepsTechnicianBusy(request('agendada', minutes(lead)), now), true);
    assert.equal(
      keepsTechnicianBusy(request('agendada', minutes(-30), { scheduledEnd: minutes(30) }), now),
      true,
    );
    assert.equal(
      keepsTechnicianBusy(request('agendada', minutes(-90), { scheduledEnd: minutes(-30) }), now),
      false,
    );
    // Sin fin guardado se supone una hora.
    assert.equal(keepsTechnicianBusy(request('agendada', minutes(-50)), now), true);
    assert.equal(keepsTechnicianBusy(request('agendada', minutes(-70)), now), false);
  });

  it('terminadas, canceladas o vencidas no ocupan', () => {
    for (const status of ['completada', 'cancelada', 'expirada']) {
      assert.equal(keepsTechnicianBusy(request(status), now), false, status);
    }
  });

  it('un negocio está ocupado solo si todos sus técnicos lo están', () => {
    const staff = [
      { id: 1n, branchId: 10n },
      { id: 2n, branchId: 20n },
      { id: 3n, branchId: 20n },
      { id: 4n, branchId: 30n },
    ];
    // El independiente (10) ocupado; en 20 queda uno libre; 30 libre.
    assert.deepEqual([...busyBranches(staff, new Set(['1', '2']))], ['10']);
    assert.deepEqual([...busyBranches(staff, new Set(['1', '2', '3']))].sort(), ['10', '20']);
    assert.equal(busyBranches([], new Set(['1'])).size, 0);
  });
});
