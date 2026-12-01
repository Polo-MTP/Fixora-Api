import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { BadRequestError } from '../../errors/app-error.ts';
import {
  SIMULATION_DEFAULT_STEPS,
  headingBetween,
  parseSimulationOptions,
  pointsAlong,
  type LngLat,
} from '../trip-simulator.rules.ts';

describe('API-73: simulador del recorrido', () => {
  it('reparte las posiciones a lo largo de la ruta y para antes del domicilio', () => {
    const route: LngLat[] = [
      [0, 0],
      [0, 1],
      [1, 1],
    ];
    const points = pointsAlong(route, 5);
    assert.equal(points.length, 5);
    assert.deepEqual(points[0], [0, 0]);
    // A la mitad del recorrido (0.97 de 2 unidades / 2): cerca de la esquina.
    assert.ok(Math.abs(points[2]![1] - 0.97) < 1e-9);
    // La última queda a 3 % del final, sobre el segundo tramo.
    assert.ok(Math.abs(points[4]![0] - 0.94) < 1e-9);
    assert.equal(points[4]![1], 1);
  });

  it('el rumbo va de 0 al norte y 90 al este', () => {
    assert.equal(headingBetween([0, 0], [0, 1]), 0);
    assert.equal(headingBetween([0, 0], [1, 0]), 90);
  });

  it('opciones por defecto y límites', () => {
    const defaults = parseSimulationOptions(undefined);
    assert.equal(defaults.from, null);
    assert.equal(defaults.steps, SIMULATION_DEFAULT_STEPS);
    const custom = parseSimulationOptions({
      latitude: 25.6,
      longitude: -103.4,
      steps: 10,
      interval_seconds: 2,
    });
    assert.deepEqual(custom.from, { latitude: 25.6, longitude: -103.4 });
    assert.equal(custom.steps, 10);
    assert.throws(() => parseSimulationOptions({ steps: 500 }), BadRequestError);
    assert.throws(() => parseSimulationOptions({ interval_seconds: 0 }), BadRequestError);
  });
});
