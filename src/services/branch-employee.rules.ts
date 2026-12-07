/**
 * API-59: reglas para dar de baja a un empleado y cambiarlo de sucursal, sin base de datos para
 * probarlas solas. El servicio arma estos datos y lanza el error que regresan.
 */

/** Un servicio en estos estados sigue abierto: el técnico no se puede ir mientras lo tenga. */
export const OPEN_SERVICE_STATUSES = [
  'pendiente',
  'aceptada',
  'agendada',
  'en_curso',
  'en_camino',
  'llegado',
] as const;

export interface EmployeeActor {
  userId: bigint;
  /** Es el proveedor dueño del negocio de la sucursal. */
  isOwner: boolean;
  /** Es gerente activo de esa sucursal. */
  isBranchManager: boolean;
}

export interface EmployeeTarget {
  userId: bigint;
  role: string;
  /** Es la cuenta del propio dueño (el proveedor independiente se registra como su técnico). */
  isOwnerAccount: boolean;
}

export interface OpenService {
  id: bigint;
  status: string;
}

export interface RuleViolation {
  status: number;
  code: string;
  message: string;
  details?: Array<{ field: string; message: string }>;
}

/** Quién puede dar de alta y con qué rol: el dueño a cualquiera; el gerente solo técnicos. */
export function checkCanCreate(actor: EmployeeActor, role: string): RuleViolation | null {
  if (actor.isOwner) return null;
  if (actor.isBranchManager) {
    return role === 'empleado'
      ? null
      : {
          status: 403,
          code: 'MANAGER_ONLY_EMPLOYEES',
          message:
            'Como gerente solo puedes dar de alta técnicos; un gerente lo da de alta el dueño.',
        };
  }
  return {
    status: 403,
    code: 'INSUFFICIENT_PERMISSIONS',
    message: 'No tienes permisos para realizar esta acción.',
  };
}

/**
 * API-64: el proveedor independiente atiende él mismo en su única sucursal, así que no da de alta
 * empleados; eso es de las empresas.
 */
export function canAddEmployees(supplierType: string | null): boolean {
  return supplierType !== 'independiente';
}

export function checkBusinessAllowsEmployees(supplierType: string | null): RuleViolation | null {
  if (canAddEmployees(supplierType)) return null;
  return {
    status: 409,
    code: 'INDEPENDENT_NO_EMPLOYEES',
    message: 'Un proveedor independiente atiende él mismo y no puede dar de alta empleados.',
  };
}

function openServicesViolation(services: OpenService[]): RuleViolation | null {
  if (!services.length) return null;
  return {
    status: 409,
    code: 'EMPLOYEE_HAS_OPEN_SERVICES',
    message:
      'El empleado tiene servicios abiertos. Espera a que terminen o reasígnalos antes de continuar.',
    details: services.map((service) => ({
      field: `service_request:${service.id.toString()}`,
      message: `Solicitud ${service.id.toString()} en estado ${service.status}.`,
    })),
  };
}

/** Dar de baja: el dueño a cualquiera menos a sí mismo; el gerente solo a técnicos de su sucursal. */
export function checkCanDeactivate(
  actor: EmployeeActor,
  target: EmployeeTarget,
  openServices: OpenService[],
): RuleViolation | null {
  if (!actor.isOwner && !actor.isBranchManager) {
    return {
      status: 403,
      code: 'INSUFFICIENT_PERMISSIONS',
      message: 'No tienes permisos para realizar esta acción.',
    };
  }
  if (target.userId === actor.userId) {
    return {
      status: 409,
      code: 'CANNOT_REMOVE_SELF',
      message: 'No puedes darte de baja a ti mismo.',
    };
  }
  if (target.isOwnerAccount) {
    return {
      status: 409,
      code: 'CANNOT_REMOVE_OWNER',
      message: 'La cuenta del dueño del negocio no se puede dar de baja.',
    };
  }
  if (!actor.isOwner && target.role !== 'empleado') {
    return {
      status: 403,
      code: 'MANAGER_ONLY_EMPLOYEES',
      message:
        'Como gerente solo puedes dar de baja técnicos; a un gerente lo da de baja el dueño.',
    };
  }
  return openServicesViolation(openServices);
}

/** Cambiar de sucursal: solo el dueño, a otra de sus sucursales, y sin servicios abiertos. */
export function checkCanMove(
  actor: EmployeeActor,
  fromBranchId: bigint,
  toBranchId: bigint,
  ownsTargetBranch: boolean,
  openServices: OpenService[],
): RuleViolation | null {
  if (!actor.isOwner) {
    return {
      status: 403,
      code: 'INSUFFICIENT_PERMISSIONS',
      message: 'Solo el dueño del negocio puede cambiar a un empleado de sucursal.',
    };
  }
  if (fromBranchId === toBranchId) {
    return { status: 400, code: 'SAME_BRANCH', message: 'El empleado ya está en esa sucursal.' };
  }
  if (!ownsTargetBranch) {
    return { status: 404, code: 'NOT_FOUND', message: 'Recurso no encontrado.' };
  }
  return openServicesViolation(openServices);
}

/** branch_id del cuerpo de PATCH; null si falta o no es un id. */
export function parseTargetBranchId(body: unknown): bigint | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const raw = (body as Record<string, unknown>).branch_id;
  const text = typeof raw === 'number' ? String(raw) : raw;
  if (typeof text !== 'string' || !/^[1-9]\d{0,17}$/.test(text)) return null;
  return BigInt(text);
}
