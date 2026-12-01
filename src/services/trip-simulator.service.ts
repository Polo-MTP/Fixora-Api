import { eq } from 'drizzle-orm';

import { db } from '../config/database.ts';
import { addresses, service_requests } from '../database/schema/tables.ts';
import { ConflictError, NotFoundError } from '../errors/app-error.ts';
import { redisKeys } from '../utils/redis-keys.ts';
import { trackingService } from './tracking.service.ts';
import {
  DEFAULT_START_OFFSET_DEGREES,
  headingBetween,
  parseSimulationOptions,
  pointsAlong,
  type LngLat,
} from './trip-simulator.rules.ts';

/** Una simulación por solicitud: empezar otra detiene la anterior. */
const running = new Map<string, ReturnType<typeof setTimeout>>();

async function destinationOf(requestId: bigint) {
  const [request] = await db
    .select({
      status: service_requests.status,
      latitude: service_requests.latitude,
      longitude: service_requests.longitude,
      addressId: service_requests.address_id,
    })
    .from(service_requests)
    .where(eq(service_requests.UniqueID, requestId))
    .limit(1);
  if (!request) throw new NotFoundError('La solicitud de servicio no existe.');
  if (request.status !== 'en_camino' && request.status !== 'en_curso') {
    throw new ConflictError(
      'Inicia el traslado primero: solo se simula mientras la solicitud está en camino.',
      'NOT_IN_TRANSIT',
    );
  }
  if (request.latitude !== null && request.longitude !== null) {
    return { latitude: Number(request.latitude), longitude: Number(request.longitude) };
  }
  if (request.addressId) {
    const [address] = await db
      .select({ latitude: addresses.latitude, longitude: addresses.longitude })
      .from(addresses)
      .where(eq(addresses.UniqueID, request.addressId))
      .limit(1);
    if (address?.latitude != null && address.longitude != null) {
      return { latitude: Number(address.latitude), longitude: Number(address.longitude) };
    }
  }
  throw new ConflictError('La solicitud no tiene un domicilio con ubicación.', 'NO_DESTINATION');
}

/** La última posición que mandó el técnico, si hay; si no, null. */
async function lastPosition(requestId: bigint) {
  const raw = await trackingService.cacheGet(redisKeys.requestTechnicianLocation(requestId));
  if (!raw) return null;
  try {
    const location = JSON.parse(raw) as { latitude?: unknown; longitude?: unknown };
    return typeof location.latitude === 'number' && typeof location.longitude === 'number'
      ? { latitude: location.latitude, longitude: location.longitude }
      : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/dev/service-requests/:id/simulate-trip (API-73). Mueve al técnico por la ruta hasta
 * unos metros del domicilio, como si mandara su ubicación desde el celular. Solo el técnico
 * asignado puede (lo valida el registro de cada posición) y solo existe fuera de producción.
 */
export async function startTripSimulation(requestId: bigint, userId: string, raw: unknown) {
  const options = parseSimulationOptions(raw);
  const destination = await destinationOf(requestId);
  const start = options.from ??
    (await lastPosition(requestId)) ?? {
      latitude: destination.latitude + DEFAULT_START_OFFSET_DEGREES,
      longitude: destination.longitude,
    };

  const route = await trackingService.calculateRouteWithOsrm(
    start.latitude,
    start.longitude,
    destination.latitude,
    destination.longitude,
  );
  const line: LngLat[] = (route.geometry?.coordinates as LngLat[] | undefined) ?? [
    [start.longitude, start.latitude],
    [destination.longitude, destination.latitude],
  ];
  const points = pointsAlong(line, options.steps);

  // La primera posición se registra ya, para que los errores de permiso salgan en la respuesta.
  await trackingService.recordTechnicianLocation(requestId, userId, {
    latitude: points[0]![1],
    longitude: points[0]![0],
    heading: headingBetween(points[0]!, points[1] ?? points[0]!),
    speed: 0,
  });

  const key = requestId.toString();
  const previous = running.get(key);
  if (previous) clearTimeout(previous);

  const speed = (route.distance_meters * 0.97) / (options.steps * options.intervalSeconds);
  const next = (index: number) => {
    if (index >= points.length) {
      running.delete(key);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        await trackingService.recordTechnicianLocation(requestId, userId, {
          latitude: points[index]![1],
          longitude: points[index]![0],
          heading: headingBetween(points[index]!, points[index + 1] ?? points[index]!),
          speed,
        });
        next(index + 1);
      } catch {
        // Ya llegó, se canceló o cambió de estado: se acaba la simulación.
        running.delete(key);
      }
    }, options.intervalSeconds * 1000);
    timer.unref?.();
    running.set(key, timer);
  };
  next(1);

  return {
    request_id: key,
    points: points.length,
    interval_seconds: options.intervalSeconds,
    duration_seconds: Math.round(points.length * options.intervalSeconds),
    distance_meters: Math.round(route.distance_meters),
    is_fallback: route.is_fallback,
  };
}
