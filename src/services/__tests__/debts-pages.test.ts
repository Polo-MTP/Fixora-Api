import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { pageOf } from '../payment.rules.ts';

describe('API-69: adeudos por páginas', () => {
  const debts = Array.from({ length: 45 }, (_, index) => index + 1);

  it('regresa la página pedida y cuántas hay', () => {
    const second = pageOf(debts, 2, 20);
    assert.deepEqual(second.items, debts.slice(20, 40));
    assert.deepEqual(second.pagination, { page: 2, limit: 20, total: 45, total_pages: 3 });
    assert.deepEqual(pageOf(debts, 3, 20).items, [41, 42, 43, 44, 45]);
  });

  it('después de la última o sin adeudos regresa una lista vacía', () => {
    assert.deepEqual(pageOf(debts, 4, 20).items, []);
    assert.deepEqual(pageOf([], 1, 20).pagination, {
      page: 1,
      limit: 20,
      total: 0,
      total_pages: 0,
    });
  });
});
