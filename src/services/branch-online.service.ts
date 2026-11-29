import { redis } from '../config/redis.ts';
import { redisKeys } from '../utils/redis-keys.ts';

export interface StaffMember {
  id: bigint;
  branchId: bigint;
}

/**
 * API-61: las sucursales con al menos un técnico en línea, según la marca de Redis de cada
 * empleado que puede atender. `null` si Redis no está disponible: no se sabe quién está conectado.
 */
export async function onlineBranchIds(staff: StaffMember[]): Promise<Set<string> | null> {
  if (!redis.isOpen) return null;
  if (!staff.length) return new Set();
  try {
    const marks = await redis.mGet(staff.map((member) => redisKeys.technicianOnline(member.id)));
    return new Set(staff.filter((_, index) => marks[index]).map((m) => m.branchId.toString()));
  } catch {
    return null;
  }
}
