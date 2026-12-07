import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';

import type { DbOperation } from './fake-db.ts';

export interface WorldUser {
  UniqueID: bigint;
  email: string;
  password_hash: string;
  state: string;
  failed_attempts: number;
  locked_until: Date | null;
  role_name: string;
  role_active: boolean;
}

export interface WorldSession {
  id: string;
  user_id: bigint;
  refresh_hash: string;
  expires_at: Date;
  revoked: boolean;
}

export interface AddUserOptions {
  email?: string;
  password?: string;
  role?: string;
  state?: string;
  roleActive?: boolean;
  failedAttempts?: number;
  lockedUntil?: Date | null;
}

/**
 * Usuarios y sesiones en memoria que responden las consultas de autenticación con la misma
 * lógica que el SQL de la API (sesión vigente = no revocada y no vencida, rotación condicionada
 * al hash del refresh token, etc.). Es estado compartido: lo que escribe el login lo lee el
 * middleware en la petición siguiente, como haría la base real.
 */
export class AuthWorld {
  readonly users: WorldUser[] = [];
  readonly sessions: WorldSession[] = [];
  private nextId = 1n;

  /** Crea un usuario con la contraseña cifrada con bcrypt (costo bajo para que las pruebas sean rápidas). */
  async addUser(options: AddUserOptions = {}): Promise<WorldUser & { password: string }> {
    const password = options.password ?? 'Clave-Segura-123';
    const id = this.nextId++;
    const user: WorldUser = {
      UniqueID: id,
      email: options.email ?? `usuario${id}@fixora.test`,
      password_hash: await bcrypt.hash(password, 4),
      state: options.state ?? 'activo',
      failed_attempts: options.failedAttempts ?? 0,
      locked_until: options.lockedUntil ?? null,
      role_name: options.role ?? 'cliente',
      role_active: options.roleActive ?? true,
    };
    this.users.push(user);
    // Se devuelve el mismo objeto que guarda el mundo (mutarlo cambia el estado de la «base»);
    // la contraseña en claro va aparte y no enumerable para que nunca salga en una consulta.
    Object.defineProperty(user, 'password', { value: password, enumerable: false });
    return user as WorldUser & { password: string };
  }

  userByEmail(email: string): WorldUser | undefined {
    return this.users.find((user) => user.email === email);
  }

  private userById(id: unknown): WorldUser | undefined {
    return this.users.find((user) => user.UniqueID === id);
  }

  /** Manejador para `installFakeDb`. */
  readonly handler = (op: DbOperation): unknown[] | undefined => {
    const key = `${op.kind}:${op.table}`;
    const has = (field: string) => op.fields.includes(field);
    const now = new Date();

    switch (key) {
      case 'select:users': {
        if (has('password_hash') && has('role_name')) {
          // Inicio de sesión: usuario + rol por correo.
          const user = this.userByEmail(String(op.params[0]));
          return user ? [{ ...user }] : [];
        }
        if (has('passwordHash')) {
          // Restablecer contraseña: por id y correo.
          const user = this.userById(op.params[0]);
          return user && user.email === op.params[1]
            ? [{ id: user.UniqueID, passwordHash: user.password_hash }]
            : [];
        }
        if (has('id') && has('email')) {
          // Solicitar recuperación: por correo.
          const user = this.userByEmail(String(op.params[0]));
          return user ? [{ id: user.UniqueID, email: user.email }] : [];
        }
        return [];
      }

      case 'select:sessions': {
        const session = this.sessions.find((item) => item.id === op.params[0]);
        const user = session && this.userById(session.user_id);
        if (!session || !user) return [];

        if (has('sessionUserId')) {
          // Middleware de autenticación: solo sesiones vigentes.
          if (session.revoked || session.expires_at <= now) return [];
          return [
            {
              sessionId: session.id,
              sessionUserId: session.user_id,
              expiresAt: session.expires_at,
              revoked: session.revoked,
              userId: user.UniqueID,
              userState: user.state,
              roleName: user.role_name,
              roleActive: user.role_active,
            },
          ];
        }
        if (has('session_id')) {
          // Renovación: la sesión tal cual está; el servicio decide si es válida.
          return [
            {
              session_id: session.id,
              session_user_id: session.user_id,
              refresh_hash: session.refresh_hash,
              expires_at: session.expires_at,
              revoked: session.revoked,
              UniqueID: user.UniqueID,
              email: user.email,
              state: user.state,
              role_name: user.role_name,
              role_active: user.role_active,
            },
          ];
        }
        return [];
      }

      case 'insert:sessions': {
        const values = op.values as Omit<WorldSession, 'revoked'>;
        this.sessions.push({ ...values, revoked: false });
        return [];
      }

      case 'update:users': {
        const user = this.userById(op.params[0]);
        if (user && op.set) Object.assign(user, op.set);
        return [];
      }

      case 'update:sessions': {
        const set = op.set ?? {};
        if ('refresh_hash' in set) {
          // Rotación: WHERE id, no revocada, mismo hash y no vencida.
          const [sid, , hash] = op.params;
          const session = this.sessions.find(
            (item) =>
              item.id === sid &&
              !item.revoked &&
              item.refresh_hash === hash &&
              item.expires_at > now,
          );
          if (!session) return [];
          session.refresh_hash = String(set.refresh_hash);
          session.expires_at = set.expires_at as Date;
          return [{ id: session.id }];
        }
        if (set.revoked === true) {
          if (op.params.length >= 4) {
            // Cerrar sesión: por id + hash del refresh token.
            const [sid, , hash] = op.params;
            const session = this.sessions.find(
              (item) =>
                item.id === sid &&
                !item.revoked &&
                item.refresh_hash === hash &&
                item.expires_at > now,
            );
            if (session) session.revoked = true;
          } else {
            // Restablecer contraseña: revoca todas las sesiones del usuario.
            for (const session of this.sessions) {
              if (session.user_id === op.params[0] && !session.revoked) session.revoked = true;
            }
          }
        }
        return [];
      }

      default:
        return [];
    }
  };

  /** Siembra una sesión vigente directamente (sin pasar por el login). */
  seedSession(user: WorldUser, overrides: Partial<WorldSession> = {}): WorldSession {
    const session: WorldSession = {
      id: randomUUID(),
      user_id: user.UniqueID,
      refresh_hash: 'sin-refresh',
      expires_at: new Date(Date.now() + 3_600_000),
      revoked: false,
      ...overrides,
    };
    this.sessions.push(session);
    return session;
  }
}
