import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.ts';
import { disableMfa, enableMfa, getMfaStatus, setupMfa } from '../services/mfa.service.ts';

function userId(req: Request): bigint {
  if (!req.user || !/^[1-9]\d*$/.test(req.user.id)) {
    throw new AppError('Debes iniciar sesión.', 401, 'AUTHENTICATION_REQUIRED');
  }
  return BigInt(req.user.id);
}

type Handler = (id: bigint, body: unknown) => Promise<unknown>;

function handle(fn: Handler, message: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await fn(userId(req), req.body);
      return res.status(200).json({ success: true, message, data });
    } catch (error) {
      return next(error);
    }
  };
}

/** GET /api/me/mfa */
export const mfaStatusController = handle((id) => getMfaStatus(id), 'Estado de la verificación.');
/** POST /api/me/mfa/setup */
export const mfaSetupController = handle(setupMfa, 'Escanea el código con tu app autenticadora.');
/** POST /api/me/mfa/enable */
export const mfaEnableController = handle(
  enableMfa,
  'Verificación en dos pasos activada. Guarda tus códigos de respaldo.',
);
/** POST /api/me/mfa/disable */
export const mfaDisableController = handle(disableMfa, 'Verificación en dos pasos desactivada.');
