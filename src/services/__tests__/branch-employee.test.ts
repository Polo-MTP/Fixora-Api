import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  canAddEmployees,
  checkBusinessAllowsEmployees,
  checkCanCreate,
  checkCanDeactivate,
  checkCanMove,
  parseTargetBranchId,
  type EmployeeActor,
  type EmployeeTarget,
} from '../branch-employee.rules.ts';

const owner: EmployeeActor = { userId: 1n, isOwner: true, isBranchManager: false };
const manager: EmployeeActor = { userId: 2n, isOwner: false, isBranchManager: true };
const technician: EmployeeTarget = { userId: 3n, role: 'empleado', isOwnerAccount: false };
const otherManager: EmployeeTarget = { userId: 4n, role: 'gerente', isOwnerAccount: false };

describe('API-59: alta de empleados', () => {
  it('el dueño da de alta a cualquiera; el gerente solo técnicos', () => {
    assert.equal(checkCanCreate(owner, 'gerente'), null);
    assert.equal(checkCanCreate(manager, 'empleado'), null);
    assert.equal(checkCanCreate(manager, 'gerente')?.code, 'MANAGER_ONLY_EMPLOYEES');
    assert.equal(
      checkCanCreate({ userId: 9n, isOwner: false, isBranchManager: false }, 'empleado')?.code,
      'INSUFFICIENT_PERMISSIONS',
    );
  });
});

describe('API-59: baja de empleados', () => {
  it('el dueño da de baja técnicos y gerentes sin servicios abiertos', () => {
    assert.equal(checkCanDeactivate(owner, technician, []), null);
    assert.equal(checkCanDeactivate(owner, otherManager, []), null);
  });

  it('nadie se da de baja a sí mismo ni al dueño', () => {
    assert.equal(
      checkCanDeactivate(manager, { userId: 2n, role: 'gerente', isOwnerAccount: false }, [])?.code,
      'CANNOT_REMOVE_SELF',
    );
    assert.equal(
      checkCanDeactivate(manager, { userId: 1n, role: 'proveedor', isOwnerAccount: true }, [])
        ?.code,
      'CANNOT_REMOVE_OWNER',
    );
  });

  it('el gerente solo da de baja técnicos', () => {
    assert.equal(checkCanDeactivate(manager, technician, []), null);
    const violation = checkCanDeactivate(manager, otherManager, []);
    assert.equal(violation?.status, 403);
    assert.equal(violation?.code, 'MANAGER_ONLY_EMPLOYEES');
  });

  it('con servicios abiertos no se puede, y dice cuáles', () => {
    const violation = checkCanDeactivate(owner, technician, [
      { id: 170n, status: 'en_camino' },
      { id: 171n, status: 'agendada' },
    ]);
    assert.equal(violation?.status, 409);
    assert.equal(violation?.code, 'EMPLOYEE_HAS_OPEN_SERVICES');
    assert.equal(violation?.details?.length, 2);
    assert.match(violation!.details![0]!.message, /170/);
  });
});

describe('API-59: cambio de sucursal', () => {
  it('solo el dueño, a otra de sus sucursales y sin servicios abiertos', () => {
    assert.equal(checkCanMove(owner, 2n, 3n, true, []), null);
    assert.equal(checkCanMove(manager, 2n, 3n, true, [])?.status, 403);
    assert.equal(checkCanMove(owner, 2n, 2n, true, [])?.code, 'SAME_BRANCH');
    assert.equal(checkCanMove(owner, 2n, 9n, false, [])?.status, 404);
    assert.equal(
      checkCanMove(owner, 2n, 3n, true, [{ id: 5n, status: 'aceptada' }])?.code,
      'EMPLOYEE_HAS_OPEN_SERVICES',
    );
  });

  it('lee branch_id del cuerpo como texto o número', () => {
    assert.equal(parseTargetBranchId({ branch_id: '3' }), 3n);
    assert.equal(parseTargetBranchId({ branch_id: 3 }), 3n);
    assert.equal(parseTargetBranchId({ branch_id: '0' }), null);
    assert.equal(parseTargetBranchId({}), null);
    assert.equal(parseTargetBranchId(null), null);
  });

  it('API-64: el proveedor independiente no da de alta empleados', () => {
    assert.equal(canAddEmployees('independiente'), false);
    assert.equal(checkBusinessAllowsEmployees('independiente')?.code, 'INDEPENDENT_NO_EMPLOYEES');
    assert.equal(canAddEmployees('empresa'), true);
    assert.equal(checkBusinessAllowsEmployees('empresa'), null);
  });
});
