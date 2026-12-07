/**
 * Entorno determinista para las pruebas. Se importa SIEMPRE primero, antes que cualquier módulo
 * de la API: los servicios leen los secretos al cargarse.
 *
 * - Sobrescribe los secretos y las URLs (no depende del .env de quien ejecuta).
 * - La base de datos y Redis apuntan a un puerto cerrado: si una prueba olvida simular una
 *   consulta, falla al instante en lugar de tocar una base real.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789-abcdefghijklmnop';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-9876543210-ponmlkjihgfedcba';
process.env.ACCESS_TOKEN_TTL = '15m';
process.env.REFRESH_TOKEN_DAYS = '7';
process.env.MAX_LOGIN_ATTEMPTS = '5';
process.env.LOCK_MINUTES = '15';
process.env.PASSWORD_RECOVERY_SECRET = 'test-recovery-secret-0123456789-abcdefghijklmnop';
process.env.EMAIL_VERIFICATION_SECRET = 'test-email-secret-0123456789-abcdefghijklmnopqr';
process.env.STORAGE_SIGNED_URL_SECRET = 'test-storage-secret-0123456789-abcdefghijklmnop';
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:1/fixora_test';
process.env.REDIS_URL = 'redis://127.0.0.1:1';
process.env.RESEND_API_KEY = 're_test_key';
process.env.RESEND_FROM_EMAIL = 'Fixora <no-reply@fixora.test>';
process.env.CORS_ORIGIN = 'https://app.fixora.test,https://admin.fixora.test';

// Un proxy delante: la IP del cliente se toma de X-Forwarded-For (aísla el límite de peticiones por prueba).
process.env.TRUST_PROXY = '1';

export const TEST_SECRETS = {
  access: process.env.JWT_ACCESS_SECRET,
  refresh: process.env.JWT_REFRESH_SECRET,
};
