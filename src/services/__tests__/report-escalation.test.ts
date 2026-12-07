import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestError } from '../../errors/app-error.ts';
import { EventBus } from '../../events/event-bus.ts';
import { DOMAIN_EVENTS, ReportEscalatedEvent } from '../../events/events/domain-events.ts';
import {
  NotificationObserver,
  type NotificationRecord,
} from '../../events/observers/notification.observer.ts';
import {
  ESCALATION_REASON_MAX,
  parseEscalateInput,
  parseInboxQuery,
} from '../../utils/support-validation.ts';

const REASON = 'El cliente pide un reembolso mayor al permitido para Soporte.';

function observerWithAdmins(adminIds: string[]) {
  const sent: NotificationRecord[] = [];
  const observer = new NotificationObserver(
    async () => {},
    async (record) => {
      sent.push(record);
    },
    async () => adminIds,
  );
  const bus = new EventBus();
  bus.register(DOMAIN_EVENTS.REPORT_ESCALATED, observer);
  return { bus, sent };
}

const escalated = (assignedTo: string | null, escalatedBy = '7') =>
  new ReportEscalatedEvent({
    reportId: '15',
    folio: 'REP-2026-000015',
    escalatedBy,
    assignedTo,
    priority: 'urgente',
    reason: REASON,
  });

describe('escalamiento de reportes a Administración (API-82)', () => {
  describe('parseEscalateInput', () => {
    it('pide el motivo y deja sin asignar y sin cambio de prioridad por defecto', () => {
      const input = parseEscalateInput({ reason: `  ${REASON}  ` });
      assert.equal(input.reason, REASON);
      assert.equal(input.assign_to, null);
      assert.equal(input.priority, null);
    });

    it('acepta un administrador y una nueva prioridad', () => {
      const input = parseEscalateInput({ reason: REASON, assign_to: '3', priority: 'urgente' });
      assert.equal(input.assign_to, 3n);
      assert.equal(input.priority, 'urgente');
    });

    it('rechaza un motivo ausente, corto o demasiado largo', () => {
      for (const reason of [undefined, 'corto', 'x'.repeat(ESCALATION_REASON_MAX + 1)]) {
        assert.throws(() => parseEscalateInput({ reason }), BadRequestError);
      }
    });

    it('rechaza prioridad inválida, assign_to inválido y campos de más', () => {
      assert.throws(() => parseEscalateInput({ reason: REASON, priority: 'maxima' }));
      assert.throws(() => parseEscalateInput({ reason: REASON, assign_to: 'abc' }));
      assert.throws(() => parseEscalateInput({ reason: REASON, status: 'resuelto' }));
      assert.throws(() => parseEscalateInput(null), BadRequestError);
    });
  });

  describe('filtro de la bandeja por área', () => {
    it('acepta soporte y administrador, y nada más', () => {
      assert.equal(parseInboxQuery({}).responsible, null);
      assert.equal(parseInboxQuery({ responsible: 'administrador' }).responsible, 'administrador');
      assert.equal(parseInboxQuery({ responsible: 'soporte' }).responsible, 'soporte');
      assert.throws(() => parseInboxQuery({ responsible: 'cliente' }), BadRequestError);
    });
  });

  describe('aviso a Administración', () => {
    it('sin asignar avisa a todos los administradores menos a quien escaló', async () => {
      const { bus, sent } = observerWithAdmins(['1', '2', '7']);
      await bus.notify(escalated(null));
      assert.deepEqual(
        sent.map((record) => record.userId),
        ['1', '2'],
      );
      assert.equal(sent[0]!.type, 'reporte_escalado');
      assert.equal(sent[0]!.entityType, 'report');
      assert.equal(sent[0]!.entityId, '15');
      assert.match(sent[0]!.title, /REP-2026-000015 escalado \(urgente\)/);
      assert.ok(sent[0]!.message.includes(REASON));
    });

    it('con un administrador asignado solo le avisa a él', async () => {
      const { bus, sent } = observerWithAdmins(['1', '2']);
      await bus.notify(escalated('2'));
      assert.deepEqual(
        sent.map((record) => record.userId),
        ['2'],
      );
    });
  });
});
