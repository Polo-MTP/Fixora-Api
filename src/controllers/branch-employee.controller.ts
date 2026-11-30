import type { NextFunction, Request, Response } from 'express';

import {
  BranchEmployeeError,
  createBranchEmployee,
  deactivateBranchEmployee,
  listBranchEmployees,
  listMyBranches,
  moveBranchEmployee,
} from '../services/branch-employee.service.ts';

function parseBranchId(value: string): bigint | null {
  if (!/^[1-9]\d{0,17}$/.test(value)) return null;
  return BigInt(value);
}

function handleError(error: unknown, res: Response, next: NextFunction): void {
  if (error instanceof BranchEmployeeError) {
    res.status(error.statusCode).json({
      error: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }
  next(error);
}

function invalidBranchId(res: Response): void {
  res.status(400).json({
    error: 'INVALID_ID',
    message: 'El identificador de la sucursal no es válido.',
  });
}

export async function listEmployees(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({
        error: 'INVALID_ACCESS_TOKEN',
        message: 'El token no es válido o ha expirado.',
      });
      return;
    }

    const rawBranchId = req.params.id;
    const branchId = typeof rawBranchId === 'string' ? parseBranchId(rawBranchId) : null;
    if (branchId === null) {
      invalidBranchId(res);
      return;
    }

    const data = await listBranchEmployees(branchId, BigInt(req.user.id), req.user.role);
    res.status(200).json({
      success: true,
      message: 'Operación realizada correctamente.',
      data,
    });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function createEmployee(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      res.status(401).json({
        error: 'INVALID_ACCESS_TOKEN',
        message: 'El token no es válido o ha expirado.',
      });
      return;
    }

    const rawBranchId = req.params.id;
    const branchId = typeof rawBranchId === 'string' ? parseBranchId(rawBranchId) : null;
    if (branchId === null) {
      invalidBranchId(res);
      return;
    }

    const data = await createBranchEmployee(branchId, BigInt(req.user.id), req.user.role, req.body);

    res.status(201).json({
      success: true,
      message: 'Operación realizada correctamente.',
      data,
    });
  } catch (error) {
    handleError(error, res, next);
  }
}

/** Sucursal y empleado de la ruta; null si alguno no es un id válido (API-59). */
function routeIds(req: Request): { branchId: bigint; employeeId: bigint } | null {
  const branchId = typeof req.params.id === 'string' ? parseBranchId(req.params.id) : null;
  const employeeId =
    typeof req.params.employeeId === 'string' ? parseBranchId(req.params.employeeId) : null;
  return branchId === null || employeeId === null ? null : { branchId, employeeId };
}

export async function deactivateEmployee(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const ids = routeIds(req);
    if (!ids) {
      res.status(400).json({ error: 'INVALID_ID', message: 'El identificador no es válido.' });
      return;
    }
    const data = await deactivateBranchEmployee(
      ids.branchId,
      ids.employeeId,
      BigInt(req.user!.id),
      req.user!.role,
    );
    res.status(200).json({ success: true, message: 'Empleado dado de baja.', data });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function moveEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const ids = routeIds(req);
    if (!ids) {
      res.status(400).json({ error: 'INVALID_ID', message: 'El identificador no es válido.' });
      return;
    }
    const data = await moveBranchEmployee(
      ids.branchId,
      ids.employeeId,
      BigInt(req.user!.id),
      req.user!.role,
      req.body,
    );
    res.status(200).json({ success: true, message: 'Empleado cambiado de sucursal.', data });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function myBranches(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await listMyBranches(BigInt(req.user!.id), req.user!.role);
    res.status(200).json({ success: true, message: 'Operación realizada correctamente.', data });
  } catch (error) {
    handleError(error, res, next);
  }
}
