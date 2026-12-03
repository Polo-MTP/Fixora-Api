import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  dbStatusesFor,
  parseScheduledFilter,
  parseStatusFilter,
} from '../../utils/service-request-status-filter.ts';

const ALLOWED = ['pendiente', 'aceptada', 'en_camino', 'completada', 'cancelada'] as const;

describe('filtro de estados del listado (API-60)', () => {
  it('sin estado no filtra', () => {
    assert.deepEqual(parseStatusFilter(undefined, ALLOWED), { ok: true, statuses: undefined });
    assert.deepEqual(parseStatusFilter('', ALLOWED), { ok: true, statuses: undefined });
  });

  it('acepta un estado o varios separados por coma, sin repetir', () => {
    assert.deepEqual(parseStatusFilter('pendiente', ALLOWED), {
      ok: true,
      statuses: ['pendiente'],
    });
    assert.deepEqual(parseStatusFilter('completada, cancelada,completada', ALLOWED), {
      ok: true,
      statuses: ['completada', 'cancelada'],
    });
  });

  it('rechaza estados desconocidos, vacíos o que no son texto', () => {
    for (const value of ['otro', 'pendiente,otro', 'pendiente,', ',', 3, ['pendiente']]) {
      assert.equal(parseStatusFilter(value, ALLOWED).ok, false, String(value));
    }
  });

  it('en_camino también busca los registros viejos en_curso', () => {
    assert.deepEqual(dbStatusesFor(['aceptada', 'en_camino']), [
      'aceptada',
      'en_camino',
      'en_curso',
    ]);
    assert.deepEqual(dbStatusesFor(['completada']), ['completada']);
  });

  it('API-70: scheduled deja solo las citas o solo las inmediatas', () => {
    assert.deepEqual(parseScheduledFilter(undefined), { ok: true, scheduled: undefined });
    assert.deepEqual(parseScheduledFilter('true'), { ok: true, scheduled: true });
    assert.deepEqual(parseScheduledFilter('false'), { ok: true, scheduled: false });
    assert.equal(parseScheduledFilter('si').ok, false);
  });
});
