import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/app-error.ts';
import {
  getMySecurityQuestion,
  getRecoveryQuestion,
  listSecurityQuestions,
  resetPasswordWithAnswer,
  setMySecurityQuestion,
} from '../services/security-question.service.ts';

function userId(req: Request): bigint {
  if (!req.user || !/^[1-9]\d*$/.test(req.user.id)) {
    throw new AppError('Debes iniciar sesión.', 401, 'AUTHENTICATION_REQUIRED');
  }
  return BigInt(req.user.id);
}

const OK = 'Operación realizada correctamente.';

/** GET /api/auth/security-questions */
export function listSecurityQuestionsController(_req: Request, res: Response) {
  return res.status(200).json({ success: true, message: OK, data: listSecurityQuestions() });
}

/** GET /api/me/security-question */
export async function getMyQuestionController(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await getMySecurityQuestion(userId(req));
    return res.status(200).json({ success: true, message: OK, data });
  } catch (error) {
    return next(error);
  }
}

/** PUT /api/me/security-question */
export async function setMyQuestionController(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await setMySecurityQuestion(userId(req), req.body);
    return res.status(200).json({ success: true, message: 'Pregunta secreta guardada.', data });
  } catch (error) {
    return next(error);
  }
}

/** POST /api/auth/forgot-password/question */
export async function recoveryQuestionController(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await getRecoveryQuestion(req.body);
    return res.status(200).json({ success: true, message: OK, data });
  } catch (error) {
    return next(error);
  }
}

/** POST /api/auth/reset-password/question */
export async function resetWithAnswerController(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await resetPasswordWithAnswer(req.body);
    return res.status(200).json({ success: true, message: data.message });
  } catch (error) {
    return next(error);
  }
}
