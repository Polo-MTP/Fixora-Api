import { Router } from 'express';

import { authenticateToken } from '../middlewares/auth.middleware.ts';
import {
  createEmployee,
  deactivateEmployee,
  listEmployees,
  moveEmployee,
  myBranches,
} from '../controllers/branch-employee.controller.ts';
import {
  getBranchAvailabilityController,
  getBranchAvailabilityDaysController,
} from '../controllers/service-request-creation.controller.ts';

const router = Router();

// API-59: las sucursales que administra la cuenta (antes de las rutas con :id).
router.get('/mine', authenticateToken, myBranches);
router.get('/:id/availability', authenticateToken, getBranchAvailabilityController);
// API-80: los próximos 14 días con sus horarios libres, para la tira de días de la app.
router.get('/:id/availability/days', authenticateToken, getBranchAvailabilityDaysController);
router.get('/:id/employees', authenticateToken, listEmployees);
router.post('/:id/employees', authenticateToken, createEmployee);
// API-59: baja y cambio de sucursal.
router.delete('/:id/employees/:employeeId', authenticateToken, deactivateEmployee);
router.patch('/:id/employees/:employeeId', authenticateToken, moveEmployee);

export default router;
