import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.ts';
import {
  listMySessions,
  revokeMySession,
  revokeOtherSessions,
} from '../services/session.service.ts';

function context(req: Request) {
  if (!req.user || !/^[1-9]\d*$/.test(req.user.id)) {
    throw new AppError('Debes iniciar sesión.', 401, 'AUTHENTICATION_REQUIRED');
  }
  return { userId: BigInt(req.user.id), sessionId: req.user.sessionId };
}

/** GET /api/me/sessions */
export async function listSessionsController(req: Request, res: Response, next: NextFunction) {
  try {
    const { userId, sessionId } = context(req);
    const data = await listMySessions(userId, sessionId);
    return res.status(200).json({ success: true, message: 'Sesiones activas.', data });
  } catch (error) {
    return next(error);
  }
}

/** DELETE /api/me/sessions/:id */
export async function revokeSessionController(req: Request, res: Response, next: NextFunction) {
  try {
    const { userId, sessionId } = context(req);
    const data = await revokeMySession(userId, sessionId, req.params.id);
    return res.status(200).json({ success: true, message: 'Sesión cerrada.', data });
  } catch (error) {
    return next(error);
  }
}

/** POST /api/me/sessions/revoke-others */
export async function revokeOtherSessionsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const { userId, sessionId } = context(req);
    const data = await revokeOtherSessions(userId, sessionId);
    return res
      .status(200)
      .json({ success: true, message: 'Se cerraron las demás sesiones.', data });
  } catch (error) {
    return next(error);
  }
}
