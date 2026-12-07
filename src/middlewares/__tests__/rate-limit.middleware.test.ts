import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimitStore } from '../rate-limit.middleware.ts';

describe('RateLimitStore', () => {
  it('elimina las ventanas expiradas y conserva las activas', () => {
    const store = new RateLimitStore(100, 5);
    store.hit('expired', 0);
    store.hit('active', 50);

    store.prune(100);

    assert.equal(store.hit('active', 75).remaining, 3);
    assert.equal(store.hit('expired', 100).remaining, 4);
  });
});
