import { BadRequestError } from '../errors/app-error.ts';

/**
 * API-68: búsqueda por nombre del negocio, sin base de datos para probarla sola. Se compara sin
 * acentos ni mayúsculas y por partes: «plomeria prueba» encuentra «Plomería Prueba - Matriz».
 */
export const MAX_NAME_QUERY = 100;

/** Con nombre se busca más lejos: quien escribe el nombre ya sabe a quién busca. */
export const NAME_SEARCH_RADIUS_KM = 50;

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** El texto de `q` ya limpio; null si no vino o está vacío. */
export function parseNameQuery(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestError('El parámetro q debe ser un texto.');
  }
  const text = normalizeText(value);
  if (text.length > MAX_NAME_QUERY) {
    throw new BadRequestError(
      `El parámetro q puede tener como máximo ${MAX_NAME_QUERY} caracteres.`,
    );
  }
  return text || null;
}

/** Cada palabra de la búsqueda aparece en el nombre del negocio o en el de la sucursal. */
export function matchesName(query: string, names: Array<string | null | undefined>): boolean {
  const haystack = normalizeText(names.filter(Boolean).join(' '));
  return query.split(' ').every((word) => haystack.includes(word));
}
