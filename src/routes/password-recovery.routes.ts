import { Router } from 'express';

import { authAccountRateLimit, authIpRateLimit } from '../middlewares/rate-limit.middleware.ts';
import {
  forgotPasswordController,
  resetPasswordController,
} from '../controllers/password-recovery.controller.ts';
import {
  listSecurityQuestionsController,
  recoveryQuestionController,
  resetWithAnswerController,
} from '../controllers/security-question.controller.ts';

const router = Router();

// ============================================================
// API-9: RECUPERACIÓN DE CONTRASEÑA
// ============================================================

// Solicitar código de recuperación.
// Ruta pública, no requiere JWT.
router.post('/forgot-password', authIpRateLimit, authAccountRateLimit, forgotPasswordController);

// Validar código y establecer nueva contraseña.
// Ruta pública, no requiere JWT.
router.post('/reset-password', authIpRateLimit, authAccountRateLimit, resetPasswordController);

// ============================================================
// API-84: RECUPERACIÓN CON PREGUNTA SECRETA
// ============================================================

// Preguntas que se pueden elegir.
router.get('/security-questions', listSecurityQuestionsController);

// Pregunta de la cuenta (o una de relleno si el correo no existe).
router.post(
  '/forgot-password/question',
  authIpRateLimit,
  authAccountRateLimit,
  recoveryQuestionController,
);

// Responder la pregunta y establecer la nueva contraseña.
router.post(
  '/reset-password/question',
  authIpRateLimit,
  authAccountRateLimit,
  resetWithAnswerController,
);

export default router;
