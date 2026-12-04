import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../event-bus.ts';
import { DOMAIN_EVENTS, ServiceRequestStatusChangedEvent } from '../events/domain-events.ts';
import {
  ALARM_WITHDRAWN_TYPE,
  AlarmWithdrawalObserver,
  stopsAlarms,
  withdrawalRecipients,
} from '../observers/alarm-withdrawal.observer.ts';

describe('API-74: quitar la alarma a los técnicos que ya no pueden responder', () => {
  let bus: EventBus;
  let lookups: { requestId: string; branchId: string | null }[];
  let sent: { userId: string; data: Record<string, string> }[];
  let alerted: string[];

  beforeEach(() => {
    bus = new EventBus();
    lookups = [];
    sent = [];
    alerted = ['70', '71', '72', '71'];
    const observer = new AlarmWithdrawalObserver(
      async (target) => {
        lookups.push(target);
        return alerted;
      },
      async (userId, data) => {
        sent.push({ userId, data });
      },
    );
    bus.register(DOMAIN_EVENTS.SERVICE_REQUEST_STATUS_CHANGED, observer);
  });

  const change = (fromStatus: string | null, toStatus: string, changedBy = '70') =>
    new ServiceRequestStatusChangedEvent({
      requestId: '15',
      fromStatus,
      toStatus,
      changedBy,
      clientId: '303',
      employeeId: null,
      branchId: '2',
    });

  it('al aceptarla avisa a los demás, sin repetir y sin el que aceptó', async () => {
    await bus.notify(change('pendiente', 'aceptada'));

    assert.deepEqual(lookups, [{ requestId: '15', branchId: '2' }]);
    assert.deepEqual(
      sent.map((item) => item.userId),
      ['71', '72'],
    );
    assert.deepEqual(sent[0].data, {
      type: ALARM_WITHDRAWN_TYPE,
      entity_type: 'service_request',
      entity_id: '15',
      status: 'aceptada',
    });
  });

  it('si el cliente la cancela o vence, avisa a todos a los que les sonó', async () => {
    await bus.notify(change('pendiente', 'cancelada', '303'));
    await bus.notify(change('pendiente', 'expirada', '0'));

    assert.equal(sent.length, 6);
    assert.deepEqual(
      sent.filter((item) => item.data.status === 'cancelada').map((item) => item.userId),
      ['70', '71', '72'],
    );
  });

  it('no avisa al crearla ni en cambios posteriores', async () => {
    await bus.notify(change(null, 'pendiente'));
    await bus.notify(change('aceptada', 'en_camino'));

    assert.equal(lookups.length, 0);
    assert.equal(sent.length, 0);
  });

  it('si un envío falla, los demás siguen', async () => {
    const failing = new EventBus();
    const delivered: string[] = [];
    failing.register(
      DOMAIN_EVENTS.SERVICE_REQUEST_STATUS_CHANGED,
      new AlarmWithdrawalObserver(
        async () => ['71', '72'],
        async (userId) => {
          if (userId === '71') throw new Error('FCM caído');
          delivered.push(userId);
        },
      ),
    );

    const summary = await failing.notify(change('pendiente', 'aceptada'));

    assert.equal(summary.failed, 0);
    assert.deepEqual(delivered, ['72']);
  });

  it('reglas', () => {
    assert.equal(stopsAlarms('pendiente', 'aceptada'), true);
    assert.equal(stopsAlarms('pendiente', 'pendiente'), false);
    assert.equal(stopsAlarms(null, 'pendiente'), false);
    assert.equal(stopsAlarms('en_camino', 'cancelada'), false);
    assert.deepEqual(withdrawalRecipients(['1', '2', '1', '3'], '3'), ['1', '2']);
  });
});
