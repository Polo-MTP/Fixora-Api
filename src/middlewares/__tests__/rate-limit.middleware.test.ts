import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimitStore, emailFromBody, rateLimit } from '../rate-limit.middleware.ts';

function run(
  middleware: ReturnType<typeof rateLimit>,
  req: { ip?: string; body?: unknown },
) {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown;
  let called = false;
  const res = {
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(value: unknown) {
      body = value;
      return this;
    },
  };
  middleware(req as never, res as never, () => {
    called = true;
  });
  return { headers, statusCode, body, called };
}

describe('RateLimitStore', () => {
  it('elimina las ventanas expiradas y conserva las activas', () => {
    const store = new RateLimitStore(100, 5);
    store.hit('expired', 0);
    store.hit('active', 50);

    store.prune(100);

    assert.equal(store.hit('active', 75).remaining, 3);
    assert.equal(store.hit('expired', 100).remaining, 4);
  });

  it('limpia automáticamente las ventanas vencidas al superar el límite de llaves', () => {
    const store = new RateLimitStore(1, 1);
    for (let index = 0; index < 10_000; index += 1) {
      store.hit(`expired-${index}`, 0);
    }

    assert.equal(store.hit('current', 1).allowed, true);
  });

  it('admite peticiones sin IP ni correo y omite correos vacíos o no textuales', () => {
    const limiter = rateLimit({
      name: 'without-extra-key',
      windowMs: 1_000,
      max: 1,
      message: 'Demasiadas peticiones',
    });

    const result = run(limiter, {});

    assert.equal(result.called, true);
    assert.equal(result.headers['RateLimit-Limit'], '1');
    assert.equal(result.headers['RateLimit-Remaining'], '0');
    assert.equal(emailFromBody({ body: { email: '  ' } } as never), undefined);
    assert.equal(emailFromBody({ body: { email: 42 } } as never), undefined);
  });
});
