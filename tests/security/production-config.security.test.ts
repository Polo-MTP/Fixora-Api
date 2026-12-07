import '../helpers/test-env.ts';
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

import { createTestUser, TestUserError } from '../../src/services/auth.test.service.ts';
import { parseCorsOrigins } from '../../src/middlewares/security.middleware.ts';

/** SEG · Configuración en producción (OWASP A05): lo que NO debe quedar expuesto. */
describe('Seguridad · configuración de producción', () => {
  let result: Record<string, { status: number; hsts: string | null; poweredBy: string | null }>;

  before(() => {
    // Primero con tsx (lo que usa el proyecto); si no carga, con el soporte nativo de TypeScript de Node.
    let line: string | undefined;
    let detail = '';
    for (const loader of [['--import', 'tsx'], []]) {
      const run = spawnSync(
        process.execPath,
        [...loader, 'tests/security/fixtures/production-app.ts'],
        {
          encoding: 'utf8',
          timeout: 90_000,
          env: { ...process.env },
        },
      );
      line = run.stdout.split('\n').find((l) => l.startsWith('RESULT '));
      if (line) break;
      detail += `\n[${loader.join(' ') || 'node'}] stdout: ${run.stdout}\nstderr: ${run.stderr.slice(0, 800)}`;
    }
    assert.ok(line, `el proceso de producción no respondió.${detail}`);
    result = JSON.parse(line.slice('RESULT '.length));
  });

  it('SEG-PRD-01 las rutas de desarrollo /api/dev/* no existen en producción', () => {
    assert.equal(result.devUsers!.status, 404);
    assert.equal(result.devTrip!.status, 404);
  });

  it('SEG-PRD-02 la documentación Swagger está apagada en producción (salvo API_DOCS=true)', () => {
    assert.equal(result.docs!.status, 404);
  });

  it('SEG-PRD-03 se envía HSTS en producción y no se anuncia X-Powered-By', () => {
    assert.match(result.health!.hsts ?? '', /max-age=\d+/);
    assert.equal(result.health!.poweredBy, null);
  });

  it('SEG-PRD-04 crear usuarios de prueba está bloqueado también a nivel de servicio', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await assert.rejects(
        createTestUser('x@fixora.test', 'Clave-Segura-123', 'administrador'),
        (error: unknown) => error instanceof TestUserError && error.code === 'TEST_USERS_DISABLED',
      );
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  it('SEG-PRD-05 en producción CORS exige una lista de orígenes (no «*» ni vacío)', () => {
    assert.throws(() => parseCorsOrigins('*', true), /CORS_ORIGIN es obligatorio/);
    assert.throws(() => parseCorsOrigins('', true), /CORS_ORIGIN es obligatorio/);
    assert.deepEqual(parseCorsOrigins('https://a.com/, https://b.com', true), [
      'https://a.com',
      'https://b.com',
    ]);
  });
});
