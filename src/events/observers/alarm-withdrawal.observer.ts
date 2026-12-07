import { and, eq } from 'drizzle-orm';
import type { Observer } from '../interfaces/observer.interface.ts';
import type { DomainEvent } from '../interfaces/domain-event.interface.ts';
import { DOMAIN_EVENTS, type ServiceRequestStatusChangedPayload } from '../events/domain-events.ts';
import { db } from '../../config/database.ts';
import {
  branches,
  business_supplier,
  employees,
  request_dispatches,
  suppliers,
} from '../../database/schema/tables.ts';
import { fcmService } from '../../services/fcm.service.ts';

/** Tipo del aviso silencioso: la app quita la alarma de esa solicitud (API-74). */
export const ALARM_WITHDRAWN_TYPE = 'solicitud_retirada';

/** A quién le pudo sonar la alarma: técnicos a los que se despachó y personal de la sucursal. */
export type AlertedUsersProvider = (target: {
  requestId: string;
  branchId: string | null;
}) => Promise<string[]>;

export type SilentPushSender = (userId: string, data: Record<string, string>) => Promise<void>;

/** La alarma solo tiene sentido mientras la solicitud está pendiente. */
export function stopsAlarms(fromStatus: string | null, toStatus: string): boolean {
  return fromStatus === 'pendiente' && toStatus !== 'pendiente';
}

/** Sin repetidos y sin quien hizo el cambio (el técnico que aceptó ya salió de la alarma). */
export function withdrawalRecipients(alerted: string[], changedBy: string): string[] {
  return [...new Set(alerted)].filter((userId) => userId !== changedBy);
}

/**
 * API-74: cuando una solicitud deja de estar pendiente (otro técnico la aceptó, el cliente la
 * canceló o venció), a los demás técnicos a los que les sonó la alarma se les manda un aviso
 * silencioso para que la quiten. No queda en el centro de notificaciones.
 */
export class AlarmWithdrawalObserver implements Observer<DomainEvent> {
  public readonly name = 'AlarmWithdrawalObserver';

  private readonly alertedUsers: AlertedUsersProvider;
  private readonly sender: SilentPushSender;

  constructor(customAlertedUsers?: AlertedUsersProvider, customSender?: SilentPushSender) {
    this.alertedUsers = customAlertedUsers ?? defaultAlertedUsers;
    this.sender =
      customSender ??
      (async (userId, data) => {
        await fcmService.sendSilentData(userId, data);
      });
  }

  public async handle(event: DomainEvent): Promise<void> {
    if (event.eventType !== DOMAIN_EVENTS.SERVICE_REQUEST_STATUS_CHANGED) return;

    const payload = event.payload as ServiceRequestStatusChangedPayload;
    if (!stopsAlarms(payload.fromStatus, payload.toStatus)) return;

    const alerted = await this.alertedUsers({
      requestId: payload.requestId,
      branchId: payload.branchId,
    });
    const data = {
      type: ALARM_WITHDRAWN_TYPE,
      entity_type: 'service_request',
      entity_id: payload.requestId,
      status: payload.toStatus,
    };

    await Promise.all(
      withdrawalRecipients(alerted, payload.changedBy).map(async (userId) => {
        try {
          await this.sender(userId, data);
        } catch (error) {
          // Si el aviso no llega, la pantalla de alarma lo detecta al volver a consultar.
          console.error('[AlarmWithdrawalObserver] No fue posible enviar el aviso:', error);
        }
      }),
    );
  }
}

async function defaultAlertedUsers(target: {
  requestId: string;
  branchId: string | null;
}): Promise<string[]> {
  const dispatched = await db
    .select({ userId: employees.user_id })
    .from(request_dispatches)
    .innerJoin(employees, eq(request_dispatches.employee_id, employees.UniqueID))
    .where(eq(request_dispatches.request_id, BigInt(target.requestId)));

  if (!target.branchId) return dispatched.map((row) => row.userId.toString());

  // Una solicitud normal le suena a todo el personal de la sucursal y al dueño (API-28).
  const branchId = BigInt(target.branchId);
  const staff = await db
    .select({ userId: employees.user_id })
    .from(employees)
    .where(and(eq(employees.branch_id, branchId), eq(employees.active, true)));
  const owners = await db
    .select({ userId: suppliers.user_id })
    .from(branches)
    .innerJoin(business_supplier, eq(branches.business_id, business_supplier.business_id))
    .innerJoin(suppliers, eq(business_supplier.supplier_id, suppliers.UniqueID))
    .where(
      and(
        eq(branches.UniqueID, branchId),
        eq(business_supplier.active, true),
        eq(suppliers.active, true),
      ),
    );

  return [...dispatched, ...staff, ...owners].map((row) => row.userId.toString());
}
