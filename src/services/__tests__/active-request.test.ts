import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { blockingRequest, type ClientRequestSnapshot } from '../active-request.rules.ts';

const now = new Date('2026-12-01T18:00:00Z');
const later = new Date('2026-12-01T18:04:00Z');
const before = new Date('2026-12-01T17:55:00Z');
const tomorrow = new Date('2026-12-02T16:00:00Z');

function request(changes: Partial<ClientRequestSnapshot>): ClientRequestSnapshot {
  return {
    id: '1',
    status: 'pendiente',
    scheduledAt: null,
    expiresAt: later,
    isEmergency: false,
    rejected: false,
    ...changes,
  };
}

describe('API-71: una solicitud inmediata a la vez', () => {
  it('sin solicitudes en marcha deja pedir', () => {
    assert.equal(blockingRequest([], now), null);
  });

  it('frena con una inmediata esperando respuesta, aceptada o con el técnico en camino', () => {
    assert.equal(blockingRequest([request({})], now)?.id, '1');
    assert.equal(blockingRequest([request({ status: 'aceptada', expiresAt: null })], now)?.id, '1');
    assert.equal(blockingRequest([request({ status: 'en_camino' })], now)?.id, '1');
    assert.equal(blockingRequest([request({ status: 'llegado' })], now)?.id, '1');
  });

  it('una emergencia esperando técnico también frena', () => {
    assert.equal(blockingRequest([request({ isEmergency: true, rejected: true })], now)?.id, '1');
  });

  it('no frena si el proveedor ya la rechazó o ya venció', () => {
    assert.equal(blockingRequest([request({ rejected: true })], now), null);
    assert.equal(blockingRequest([request({ expiresAt: before })], now), null);
  });

  it('las citas para otro momento no frenan, pero una cita que ya empezó sí', () => {
    assert.equal(blockingRequest([request({ scheduledAt: tomorrow, expiresAt: null })], now), null);
    assert.equal(
      blockingRequest(
        [request({ status: 'aceptada', scheduledAt: tomorrow, expiresAt: null })],
        now,
      ),
      null,
    );
    assert.equal(
      blockingRequest([request({ status: 'en_camino', scheduledAt: tomorrow })], now)?.id,
      '1',
    );
  });
});
