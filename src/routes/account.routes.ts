import { Router } from 'express';

import * as accountController from '../controllers/account.controller.ts';
import { employeeProfileController } from '../controllers/employee-profile.controller.ts';

import { authenticateToken } from '../middlewares/auth.middleware.ts';
import { notificationsController } from '../controllers/notifications.controller.ts';
import {
  listSessionsController,
  revokeOtherSessionsController,
  revokeSessionController,
} from '../controllers/session.controller.ts';
import {
  getMyQuestionController,
  setMyQuestionController,
} from '../controllers/security-question.controller.ts';
import {
  mfaDisableController,
  mfaEnableController,
  mfaSetupController,
  mfaStatusController,
} from '../controllers/mfa.controller.ts';
import {
  listMyDebtsController,
  listMyPaymentsController,
} from '../controllers/payment.controller.ts';

const router = Router();

// Se monta en /api/me (ver app.ts), como dice el contrato.
// Todas las rutas de este módulo requieren autenticación.
router.use(authenticateToken);

// ============================================================
// PAGOS Y ADEUDOS (API-37)
// ============================================================

// Pagos que hizo el cliente o que recibió el proveedor.
router.get('/payments', listMyPaymentsController);
// Servicios terminados con saldo: lo que debe el cliente o lo que le deben al proveedor.
router.get('/debts', listMyDebtsController);

// ============================================================
// CENTRO DE NOTIFICACIONES (API-25)
// ============================================================

router.get('/notifications', (req, res, next) => notificationsController.list(req, res, next));
router.post('/notifications/read-all', (req, res, next) =>
  notificationsController.markAllAsRead(req, res, next),
);
router.post('/notifications/:id/read', (req, res, next) =>
  notificationsController.markAsRead(req, res, next),
);

// ============================================================
// DATOS PERSONALES
// ============================================================

router.get('/', accountController.getMe);

router.patch('/', accountController.updateMe);

router.patch('/password', accountController.changePassword);

// ============================================================
// SESIONES ACTIVAS (API-83)
// ============================================================

router.get('/sessions', listSessionsController);
router.post('/sessions/revoke-others', revokeOtherSessionsController);
router.delete('/sessions/:id', revokeSessionController);

// ============================================================
// PREGUNTA SECRETA (API-84)
// ============================================================

router.get('/security-question', getMyQuestionController);
router.put('/security-question', setMyQuestionController);

// ============================================================
// VERIFICACIÓN EN DOS PASOS (API-85)
// ============================================================

router.get('/mfa', mfaStatusController);
router.post('/mfa/setup', mfaSetupController);
router.post('/mfa/enable', mfaEnableController);
router.post('/mfa/disable', mfaDisableController);

// Poner o quitar la foto de perfil de la cuenta (API-10)
router.put('/photo', accountController.updateMyPhotoController);

// ============================================================
// PERFIL DE EMPLEADO
// ============================================================

router.get('/employee-profile', employeeProfileController.getMyEmployeeProfile);

// ============================================================
// DIRECCIONES
// ============================================================

router.get('/addresses', accountController.listAddresses);

router.post('/addresses', accountController.createAddress);

router.get('/addresses/:id', accountController.getAddress);

router.patch('/addresses/:id/main', accountController.setMain);

router.patch('/addresses/:id', accountController.updateAddress);

router.delete('/addresses/:id', accountController.deactivateAddress);

export default router;
