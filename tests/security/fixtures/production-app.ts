// Arranca createApp() con NODE_ENV=production y imprime lo que ve un atacante desde fuera.
import '../../helpers/test-env.ts';

process.env.NODE_ENV = 'production';
process.env.DATA_ENCRYPTION_KEY = 'k'.repeat(48);

const { createApp } = await import('../../../src/create-app.ts');
const server = createApp().listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const { port } = server.address() as { port: number };

const probe = async (method: string, path: string, body?: unknown) => {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  await response.text();
  return {
    status: response.status,
    hsts: response.headers.get('strict-transport-security'),
    poweredBy: response.headers.get('x-powered-by'),
  };
};

console.log(
  'RESULT ' +
    JSON.stringify({
      docs: await probe('GET', '/api/docs/'),
      devUsers: await probe('POST', '/api/dev/users', {
        email: 'x@y.co',
        password: 'Clave-Segura-123',
        role: 'administrador',
      }),
      devTrip: await probe('POST', '/api/dev/trips'),
      health: await probe('GET', '/health'),
    }),
);
server.close();
process.exit(0);
