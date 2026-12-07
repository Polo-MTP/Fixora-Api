import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';

import { authenticateToken } from '../middlewares/auth.middleware.ts';
import { BadRequestError } from '../errors/app-error.ts';
import { startTripSimulation } from '../services/trip-simulator.service.ts';

/** API-73: herramientas para probar el seguimiento; se montan solo fuera de producción. */
const router = Router();

router.post(
  '/service-requests/:id/simulate-trip',
  authenticateToken,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const raw = String(req.params.id ?? '');
      if (!/^[1-9]\d{0,17}$/.test(raw)) {
        throw new BadRequestError(
          'El identificador de la solicitud no es válido.',
          'VALIDATION_ERROR',
        );
      }
      const data = await startTripSimulation(BigInt(raw), req.user!.id, req.body);
      res.status(202).json({ success: true, message: 'Recorrido simulado en marcha.', data });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
