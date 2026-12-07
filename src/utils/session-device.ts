import { BadRequestError } from '../errors/app-error.ts';

export const DEVICE_NAME_MAX = 120;
export const USER_AGENT_MAX = 255;
export const IP_ADDRESS_MAX = 64;

export type SessionPlatform = 'android' | 'web' | 'desconocido';

export interface SessionClient {
  deviceName?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Nombre del dispositivo que manda la app al iniciar sesión (opcional). */
export function parseDeviceName(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestError('device_name debe ser texto.', 'VALIDATION_ERROR');
  }
  // Se quitan caracteres de control para que el nombre se muestre tal cual en la lista.
  const clean = [...value]
    .map((char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;
  if (clean.length > DEVICE_NAME_MAX) {
    throw new BadRequestError(
      `device_name no debe exceder ${DEVICE_NAME_MAX} caracteres.`,
      'VALIDATION_ERROR',
    );
  }
  return clean;
}

/** Recorta un texto del cliente (user agent o IP) al largo de su columna. */
export function clip(value: string | null | undefined, max: number): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  return clean ? clean.slice(0, max) : null;
}

export function parseSessionId(value: unknown): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new BadRequestError('El identificador de la sesión no es válido.', 'VALIDATION_ERROR');
  }
  return value.toLowerCase();
}

function browserOf(ua: string): string | null {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return null;
}

function systemOf(ua: string): string | null {
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/Linux/.test(ua)) return 'Linux';
  return null;
}

/**
 * Nombre legible del dispositivo de una sesión. La app manda el modelo del celular; para el
 * portal web se arma con el navegador y el sistema del user agent.
 */
export function describeDevice(
  deviceName: string | null,
  userAgent: string | null,
): { device: string; platform: SessionPlatform } {
  const ua = userAgent ?? '';
  const isApp = /okhttp|Dalvik|FixoraApp/i.test(ua);
  if (deviceName) return { device: deviceName, platform: isApp || !ua ? 'android' : 'web' };
  if (isApp) return { device: 'App de Fixora en Android', platform: 'android' };

  const browser = browserOf(ua);
  const system = systemOf(ua);
  if (browser || system) {
    const device = browser && system ? `${browser} en ${system}` : (browser ?? system)!;
    return { device, platform: 'web' };
  }
  return { device: 'Dispositivo desconocido', platform: 'desconocido' };
}
