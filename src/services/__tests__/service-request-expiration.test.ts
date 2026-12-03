import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { rejectedBeforeExpiring } from '../service-request-expiration.rules.ts';

describe('API-62: aviso de solicitud expirada', () => {
  it('no avisa cuando el proveedor ya la había rechazado', () => {
    assert.equal(rejectedBeforeExpiring({ isEmergency: false, unanswered: 0, rejected: 1 }), true);
  });

  it('avisa cuando nadie respondió', () => {
    assert.equal(rejectedBeforeExpiring({ isEmergency: false, unanswered: 1, rejected: 0 }), false);
    assert.equal(rejectedBeforeExpiring({ isEmergency: false, unanswered: 0, rejected: 0 }), false);
  });

  it('avisa si algún técnico quedó sin responder aunque otro la rechazara', () => {
    assert.equal(rejectedBeforeExpiring({ isEmergency: false, unanswered: 1, rejected: 1 }), false);
  });

  it('en una emergencia siempre avisa: el rechazo no le llega al cliente', () => {
    assert.equal(rejectedBeforeExpiring({ isEmergency: true, unanswered: 0, rejected: 3 }), false);
  });
});
