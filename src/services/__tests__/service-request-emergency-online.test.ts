import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { onlyOnline } from '../service-request-emergency.service.ts';

describe('API-66: emergencias solo a técnicos en línea', () => {
  const candidates = [{ employeeId: 2n }, { employeeId: 6n }, { employeeId: 9n }];

  it('deja solo a los que siguen en línea', () => {
    assert.deepEqual(onlyOnline(candidates, new Set(['2', '9'])), [
      { employeeId: 2n },
      { employeeId: 9n },
    ]);
  });

  it('sin nadie en línea no le llega a nadie', () => {
    assert.deepEqual(onlyOnline(candidates, new Set()), []);
  });

  it('si Redis no responde cuenta solo el horario, como antes', () => {
    assert.equal(onlyOnline(candidates, null).length, 3);
  });
});
