import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RECOVERY_CODE_COUNT,
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  otpauthUrl,
  timeStep,
  totpAt,
  verifyTotp,
} from '../../utils/totp.ts';

// Secreto de los vectores de prueba de la RFC 6238 (SHA-1): «12345678901234567890».
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('verificación en dos pasos (API-85)', () => {
  it('base32 ida y vuelta', () => {
    const bytes = Buffer.from('Fixora 2026!');
    assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
    assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
  });

  it('coincide con los vectores de la RFC 6238', () => {
    // Los vectores son de 8 dígitos; la app usa los últimos 6.
    assert.equal(totpAt(RFC_SECRET, timeStep(59_000), 8), '94287082');
    assert.equal(totpAt(RFC_SECRET, timeStep(1_111_111_109_000), 8), '07081804');
    assert.equal(totpAt(RFC_SECRET, timeStep(1_234_567_890_000), 8), '89005924');
    assert.equal(totpAt(RFC_SECRET, timeStep(59_000)), '287082');
  });

  it('acepta un paso antes o después, por el desfase del reloj', () => {
    const now = 1_796_000_000_000;
    const step = timeStep(now);
    assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step), now), step);
    assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), now), step - 1);
    assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 1), now), step + 1);
    assert.equal(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 3), now), null);
  });

  it('no acepta el mismo código dos veces ni códigos mal formados', () => {
    const now = 1_796_000_000_000;
    const step = timeStep(now);
    const code = totpAt(RFC_SECRET, step);
    assert.equal(verifyTotp(RFC_SECRET, code, now, step), null);
    assert.equal(verifyTotp(RFC_SECRET, '12345', now), null);
    assert.equal(verifyTotp(RFC_SECRET, 'abcdef', now), null);
  });

  it('genera secretos de 160 bits', () => {
    const secret = generateTotpSecret();
    assert.equal(base32Decode(secret).length, 20);
    assert.notEqual(generateTotpSecret(), secret);
  });

  it('arma el enlace otpauth para la app autenticadora', () => {
    const url = otpauthUrl('ana@fixora.test', 'JBSWY3DPEHPK3PXP');
    assert.ok(url.startsWith('otpauth://totp/Fixora%3Aana%40fixora.test?'));
    assert.ok(url.includes('secret=JBSWY3DPEHPK3PXP'));
    assert.ok(url.includes('issuer=Fixora'));
  });

  it('los códigos de respaldo son distintos y se reconocen sin importar mayúsculas', () => {
    const codes = generateRecoveryCodes();
    assert.equal(codes.length, RECOVERY_CODE_COUNT);
    assert.equal(new Set(codes).size, RECOVERY_CODE_COUNT);
    for (const code of codes) assert.ok(looksLikeRecoveryCode(code), code);
    assert.equal(hashRecoveryCode(codes[0]!), hashRecoveryCode(` ${codes[0]!.toUpperCase()} `));
    assert.equal(looksLikeRecoveryCode('123456'), false);
  });
});
