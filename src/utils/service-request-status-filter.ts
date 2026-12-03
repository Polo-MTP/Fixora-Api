/**
 * API-60: filtro `status` del listado de solicitudes. Acepta un estado o varios separados por coma
 * (`completada,cancelada`), para que la app junte grupos de estados en una sola lista paginada.
 */

export type StatusFilter<T extends string> =
  { ok: true; statuses: T[] | undefined } | { ok: false; message: string };

/** Los estados pedidos, sin repetir y en su orden; `statuses` es `undefined` si no se pidió ninguno. */
export function parseStatusFilter<T extends string>(
  value: unknown,
  allowed: readonly T[],
): StatusFilter<T> {
  if (value === undefined || value === '') return { ok: true, statuses: undefined };
  const parts = typeof value === 'string' ? value.split(',').map((part) => part.trim()) : [];
  if (!parts.length || parts.some((part) => !allowed.includes(part as T))) {
    return {
      ok: false,
      message: `El estado debe ser uno o varios, separados por coma, de: ${allowed.join(', ')}.`,
    };
  }
  return { ok: true, statuses: [...new Set(parts as T[])] };
}

/** Los estados de la base para cada estado público: `en_camino` incluye los viejos `en_curso`. */
export function dbStatusesFor(statuses: readonly string[]): string[] {
  const result = new Set<string>();
  for (const status of statuses) {
    result.add(status);
    if (status === 'en_camino') result.add('en_curso');
  }
  return [...result];
}

/**
 * API-70: filtro `scheduled` del listado. `true` deja solo las citas (con fecha agendada) y
 * `false` solo las inmediatas; sin él, todas. La app lo usa para contar las citas por aprobar.
 */
export function parseScheduledFilter(
  value: unknown,
): { ok: true; scheduled: boolean | undefined } | { ok: false; message: string } {
  if (value === undefined || value === '') return { ok: true, scheduled: undefined };
  if (value === 'true') return { ok: true, scheduled: true };
  if (value === 'false') return { ok: true, scheduled: false };
  return { ok: false, message: 'El parámetro scheduled debe ser true o false.' };
}
