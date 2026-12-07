import jwt from 'jsonwebtoken';

import { TEST_SECRETS } from './test-env.ts';

export interface TokenOptions {
  sub?: string;
  role?: string;
  sid?: string;
  type?: string;
  scope?: string;
  secret?: string;
  issuer?: string;
  audience?: string;
  expiresIn?: string | number;
  algorithm?: jwt.Algorithm;
  extra?: Record<string, unknown>;
}

/** Fabrica un JWT de acceso con los mismos datos que firma la API; cada opción permite alterarlo. */
export function signAccessToken(options: TokenOptions = {}): string {
  const payload: Record<string, unknown> = {
    sub: options.sub ?? '1',
    role: options.role ?? 'cliente',
    sid: options.sid ?? 'sesion-1',
    type: options.type ?? 'access',
    ...(options.scope ? { scope: options.scope } : {}),
    ...options.extra,
  };
  return jwt.sign(payload, options.secret ?? TEST_SECRETS.access, {
    issuer: options.issuer ?? 'fixora-api',
    audience: options.audience ?? 'fixora-client',
    expiresIn: (options.expiresIn ?? '15m') as jwt.SignOptions['expiresIn'],
    algorithm: options.algorithm ?? 'HS256',
  });
}

/** Un token «alg: none», sin firma: ninguna API correcta debe aceptarlo. */
export function unsignedToken(payload: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(payload)}.`;
}
