import { BadRequestError } from '../errors/app-error.ts';

/**
 * API-73: simulador del recorrido del técnico, solo fuera de producción, para probar el seguimiento
 * sin manejar de verdad. Estas reglas no tocan la base para probarlas solas.
 */
export const SIMULATION_DEFAULT_STEPS = 40;
export const SIMULATION_MAX_STEPS = 120;
export const SIMULATION_DEFAULT_INTERVAL_SECONDS = 4;

/** Sin otra salida, el técnico arranca a unos 2 km al norte del domicilio. */
export const DEFAULT_START_OFFSET_DEGREES = 0.018;

export type LngLat = [number, number];

export interface SimulationOptions {
  from: { latitude: number; longitude: number } | null;
  steps: number;
  intervalSeconds: number;
}

function numberIn(
  value: unknown,
  field: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || value === null) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new BadRequestError(
      `${field} debe ser un número entre ${min} y ${max}.`,
      'VALIDATION_ERROR',
    );
  }
  return parsed;
}

export function parseSimulationOptions(raw: unknown): SimulationOptions {
  const body =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const hasFrom = body.latitude !== undefined || body.longitude !== undefined;
  return {
    from: hasFrom
      ? {
          latitude: numberIn(body.latitude, 'latitude', -90, 90, 0),
          longitude: numberIn(body.longitude, 'longitude', -180, 180, 0),
        }
      : null,
    steps: Math.round(
      numberIn(body.steps, 'steps', 2, SIMULATION_MAX_STEPS, SIMULATION_DEFAULT_STEPS),
    ),
    intervalSeconds: numberIn(
      body.interval_seconds,
      'interval_seconds',
      1,
      30,
      SIMULATION_DEFAULT_INTERVAL_SECONDS,
    ),
  };
}

/**
 * [count] posiciones repartidas a la misma distancia sobre la ruta, de la salida hasta unos metros
 * antes del domicilio (el técnico marca «Llegué» él mismo).
 */
export function pointsAlong(route: LngLat[], count: number, reach = 0.97): LngLat[] {
  if (route.length < 2) return route.slice();
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < route.length; i++) {
    const length = Math.hypot(route[i]![0] - route[i - 1]![0], route[i]![1] - route[i - 1]![1]);
    lengths.push(length);
    total += length;
  }
  const points: LngLat[] = [];
  for (let k = 0; k < count; k++) {
    let target = (total * reach * k) / Math.max(count - 1, 1);
    let i = 0;
    while (i < lengths.length - 1 && target > lengths[i]!) {
      target -= lengths[i]!;
      i++;
    }
    const fraction = lengths[i] ? Math.min(target / lengths[i]!, 1) : 0;
    const [x0, y0] = route[i]!;
    const [x1, y1] = route[i + 1]!;
    points.push([x0 + (x1 - x0) * fraction, y0 + (y1 - y0) * fraction]);
  }
  return points;
}

/** Hacia dónde va, en grados desde el norte, para que el marcador apunte bien. */
export function headingBetween(from: LngLat, to: LngLat): number {
  const degrees = (Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI;
  return (degrees + 360) % 360;
}
