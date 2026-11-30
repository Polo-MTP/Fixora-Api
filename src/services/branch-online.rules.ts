/**
 * API-61: «disponible ahora» en la búsqueda y el mapa. Antes bastaba con el horario de la sucursal;
 * ahora también hace falta al menos un técnico en línea. Sin datos de Redis no se sabe quién está
 * conectado, así que se usa solo el horario para no dejar el mapa vacío.
 */
export function isAvailableNow(openNow: boolean, onlineNow: boolean | null): boolean {
  return openNow && (onlineNow ?? true);
}
