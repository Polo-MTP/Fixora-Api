import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isReminderDue } from '../appointment-reminder.service.ts';
import { EventBus } from '../../events/event-bus.ts';
import { DOMAIN_EVENTS, AppointmentReminderEvent } from '../../events/events/domain-events.ts';
import {
  NotificationObserver,
  type NotificationRecord,
} from '../../events/observers/notification.observer.ts';

const now = new Date('2026-12-08T15:10:00Z');
const minutes = (value: number) => new Date(now.getTime() + value * 60_000);
const cita = (status: string, scheduledAt: Date | null, reminderSentAt: Date | null = null) => ({
  status,
  scheduledAt,
  reminderSentAt,
});

describe('API-78: recordatorio una hora antes de la cita', () => {
  it('toca dentro de la última hora antes de la cita, una sola vez', () => {
    assert.equal(isReminderDue(cita('agendada', minutes(50)), now), true);
    assert.equal(isReminderDue(cita('aceptada', minutes(60)), now), true);
    assert.equal(isReminderDue(cita('agendada', minutes(61)), now), false);
    assert.equal(isReminderDue(cita('agendada', minutes(50), minutes(-5)), now), false);
  });

  it('no toca si ya pasó la hora, si no es cita o si no está aprobada o ya empezó', () => {
    assert.equal(isReminderDue(cita('agendada', minutes(-1)), now), false);
    assert.equal(isReminderDue(cita('aceptada', null), now), false);
    for (const status of ['pendiente', 'en_camino', 'llegado', 'cancelada', 'completada']) {
      assert.equal(isReminderDue(cita(status, minutes(30)), now), false, status);
    }
  });

  it('avisa al cliente y al técnico, en el canal de citas', async () => {
    const pushed: NotificationRecord[] = [];
    const bus = new EventBus();
    bus.register(
      DOMAIN_EVENTS.APPOINTMENT_REMINDER,
      new NotificationObserver(
        async () => {},
        async (record) => {
          pushed.push(record);
        },
        async () => [],
        async () => false,
        async () => [],
      ),
    );

    await bus.notify(
      new AppointmentReminderEvent({
        requestId: '335',
        clientId: '303',
        technicianUserId: '91',
        startsAt: '2026-12-08T16:00:00.000Z',
        timezone: 'America/Monterrey',
        categoryName: 'Plomería',
        businessName: 'Plomería Prueba',
      }),
    );

    assert.deepEqual(
      pushed.map((record) => record.userId),
      ['303', '91'],
    );
    const [client, technician] = pushed;
    assert.equal(client.type, 'recordatorio_cita');
    assert.equal(client.title, 'Tu cita es pronto');
    assert.equal(
      client.message,
      'Tu cita de Plomería con Plomería Prueba empieza a las 10:00. Te avisaremos cuando el técnico vaya en camino.',
    );
    assert.equal(
      technician.message,
      'Tu cita de Plomería empieza a las 10:00. Ya puedes iniciar el traslado.',
    );
    for (const record of pushed) {
      assert.equal(record.entityId, '335');
      assert.equal(record.channelId, 'citas');
      assert.ok(!record.alarm);
    }
  });
});
