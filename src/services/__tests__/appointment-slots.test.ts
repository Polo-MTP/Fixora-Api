import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AVAILABILITY_DAYS_DEFAULT,
  freeSlots,
  parseAvailabilityDays,
  type SlotInputs,
} from '../appointment-slots.rules.ts';

const at = (time: string) => new Date(`2026-12-08T${time}:00Z`);
const base = (extra: Partial<SlotInputs> = {}): SlotInputs => ({
  ranges: [{ start: at('15:00'), end: at('18:00') }],
  durationMinutes: 60,
  employeeIds: [1n],
  blocks: [],
  bookings: [],
  durationByCategory: new Map([['7', 60]]),
  now: at('08:00').getTime(),
  ...extra,
});
const starts = (inputs: SlotInputs) =>
  freeSlots(inputs).map((slot) => slot.starts_at.slice(11, 16));

describe('freeSlots (API-80)', () => {
  it('ofrece cada 30 minutos los horarios que caben completos en el horario', () => {
    assert.deepEqual(starts(base()), ['15:00', '15:30', '16:00', '16:30', '17:00']);
    const [first] = freeSlots(base());
    assert.equal(first?.ends_at, at('16:00').toISOString());
  });

  it('omite los horarios que ya pasaron', () => {
    assert.deepEqual(starts(base({ now: at('16:00').getTime() })), ['16:30', '17:00']);
  });

  it('quita los horarios que se enciman con una cita del único técnico', () => {
    const bookings = [{ employeeId: 1n, start: at('16:00'), end: at('17:00'), categoryId: 7n }];
    assert.deepEqual(starts(base({ bookings })), ['15:00', '17:00']);
  });

  it('usa la duración de la categoría si la cita no guarda su fin', () => {
    const bookings = [{ employeeId: 1n, start: at('15:00'), end: null, categoryId: 7n }];
    assert.deepEqual(starts(base({ bookings })), ['16:00', '16:30', '17:00']);
  });

  it('quita los horarios de un bloqueo', () => {
    const blocks = [{ employeeId: 1n, start: at('15:00'), end: at('16:30') }];
    assert.deepEqual(starts(base({ blocks })), ['16:30', '17:00']);
  });

  it('con otro técnico libre el horario sigue disponible', () => {
    const bookings = [{ employeeId: 1n, start: at('16:00'), end: at('17:00'), categoryId: 7n }];
    assert.deepEqual(starts(base({ employeeIds: [1n, 2n], bookings })), [
      '15:00',
      '15:30',
      '16:00',
      '16:30',
      '17:00',
    ]);
  });

  it('junta los tramos del día y no repite horarios', () => {
    const ranges = [
      { start: at('15:00'), end: at('16:00') },
      { start: at('15:00'), end: at('16:00') },
      { start: at('20:00'), end: at('21:00') },
    ];
    assert.deepEqual(starts(base({ ranges })), ['15:00', '20:00']);
  });

  it('sin técnicos no hay horarios', () => {
    assert.deepEqual(freeSlots(base({ employeeIds: [] })), []);
  });
});

describe('parseAvailabilityDays (API-80)', () => {
  it('sin valor usa 14 días', () => {
    assert.equal(parseAvailabilityDays(undefined), AVAILABILITY_DAYS_DEFAULT);
    assert.equal(AVAILABILITY_DAYS_DEFAULT, 14);
  });

  it('acepta de 1 a 31', () => {
    assert.equal(parseAvailabilityDays('1'), 1);
    assert.equal(parseAvailabilityDays('31'), 31);
  });

  it('rechaza valores fuera de rango o que no son enteros', () => {
    for (const value of ['0', '32', '-1', '7.5', 'abc', '', ['14']]) {
      assert.equal(parseAvailabilityDays(value), null, String(value));
    }
  });
});
