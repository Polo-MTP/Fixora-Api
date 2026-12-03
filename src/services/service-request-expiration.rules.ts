/**
 * API-62: cuándo se le avisa al cliente que su solicitud expiró, sin base de datos para probarlo
 * solo.
 *
 * Una solicitud directa que el proveedor rechazó sigue pendiente hasta su vencimiento (API-30); el
 * cliente ya recibió el aviso del rechazo, así que el de «expiró» le llega minutos después como si
 * fuera otra cosa, a veces cuando ya mandó o canceló otra solicitud. En una emergencia no hay aviso
 * de rechazo, así que ahí sí se avisa que nadie la tomó.
 */
export interface ExpirationOutcome {
  isEmergency: boolean;
  /** Técnicos a los que les llegó y no respondieron antes del vencimiento. */
  unanswered: number;
  /** Técnicos que la rechazaron. */
  rejected: number;
}

export function rejectedBeforeExpiring(outcome: ExpirationOutcome): boolean {
  return !outcome.isEmergency && outcome.rejected > 0 && outcome.unanswered === 0;
}
