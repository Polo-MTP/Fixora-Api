import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { and, eq } from 'drizzle-orm';
import { db } from '../config/database.ts';
import { security_questions, sessions, users } from '../database/schema/tables.ts';
import { AppError, BadRequestError } from '../errors/app-error.ts';
import {
  SECURITY_QUESTIONS,
  decoyQuestion,
  parseEmail,
  parseResetWithAnswerInput,
  parseSetQuestionInput,
  questionText,
} from '../utils/security-question.ts';

const SALT_ROUNDS = 12;
const MAX_ANSWER_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

// Secreto para la pregunta de relleno. Se reutiliza el de la recuperación por correo; si falta,
// uno temporal por proceso basta, porque solo decide qué pregunta de relleno se muestra.
const DECOY_SECRET = process.env.PASSWORD_RECOVERY_SECRET || randomBytes(32).toString('hex');

// Hash de relleno para tardar lo mismo cuando la cuenta no existe.
const DUMMY_HASH = bcrypt.hashSync('respuesta-de-relleno', SALT_ROUNDS);

const INVALID_ANSWER = () =>
  new BadRequestError('La respuesta no es correcta.', 'INVALID_SECURITY_ANSWER');

/** GET /api/auth/security-questions: las preguntas que se pueden elegir. */
export function listSecurityQuestions() {
  return SECURITY_QUESTIONS.map(({ code, text }) => ({ code, text }));
}

/** GET /api/me/security-question */
export async function getMySecurityQuestion(userId: bigint) {
  const [row] = await db
    .select({ question: security_questions.question, updatedAt: security_questions.updated_at })
    .from(security_questions)
    .where(eq(security_questions.user_id, userId))
    .limit(1);

  return row
    ? {
        configured: true,
        question: row.question,
        question_text: questionText(row.question),
        updated_at: row.updatedAt.toISOString(),
      }
    : { configured: false, question: null, question_text: null, updated_at: null };
}

/** PUT /api/me/security-question: configura o cambia la pregunta. Pide la contraseña actual. */
export async function setMySecurityQuestion(userId: bigint, rawBody: unknown) {
  const input = parseSetQuestionInput(rawBody);

  const [user] = await db
    .select({ passwordHash: users.password_hash })
    .from(users)
    .where(eq(users.UniqueID, userId))
    .limit(1);
  if (!user || !(await bcrypt.compare(input.currentPassword, user.passwordHash))) {
    throw new BadRequestError(
      'La contraseña actual es incorrecta.',
      'ACCOUNT_INCORRECT_CURRENT_PASSWORD',
    );
  }

  const answerHash = await bcrypt.hash(input.answer, SALT_ROUNDS);
  const now = new Date();
  await db
    .insert(security_questions)
    .values({ user_id: userId, question: input.question, answer_hash: answerHash, updated_at: now })
    .onConflictDoUpdate({
      target: security_questions.user_id,
      set: {
        question: input.question,
        answer_hash: answerHash,
        failed_attempts: 0,
        locked_until: null,
        updated_at: now,
      },
    });

  return getMySecurityQuestion(userId);
}

async function findByEmail(email: string) {
  const [row] = await db
    .select({
      userId: users.UniqueID,
      passwordHash: users.password_hash,
      question: security_questions.question,
      answerHash: security_questions.answer_hash,
      failedAttempts: security_questions.failed_attempts,
      lockedUntil: security_questions.locked_until,
    })
    .from(users)
    .innerJoin(security_questions, eq(security_questions.user_id, users.UniqueID))
    .where(eq(users.email, email))
    .limit(1);
  return row;
}

/**
 * POST /api/auth/forgot-password/question: la pregunta de la cuenta. Si el correo no existe o
 * no tiene pregunta, responde con una de relleno (siempre la misma para ese correo), para no
 * revelar qué cuentas existen.
 */
export async function getRecoveryQuestion(rawBody: unknown) {
  const body = (rawBody ?? {}) as Record<string, unknown>;
  const email = parseEmail(body.email);
  const row = await findByEmail(email);
  const question = row?.question ?? decoyQuestion(email, DECOY_SECRET);
  return { question, question_text: questionText(question) };
}

/**
 * POST /api/auth/reset-password/question: si la respuesta es correcta, cambia la contraseña y
 * cierra todas las sesiones. Cinco respuestas equivocadas bloquean este método 15 minutos.
 */
export async function resetPasswordWithAnswer(rawBody: unknown) {
  const input = parseResetWithAnswerInput(rawBody);
  const row = await findByEmail(input.email);

  if (!row) {
    await bcrypt.compare(input.answer, DUMMY_HASH);
    throw INVALID_ANSWER();
  }

  const now = new Date();
  if (row.lockedUntil && row.lockedUntil > now) {
    const minutes = Math.ceil((row.lockedUntil.getTime() - now.getTime()) / 60_000);
    throw new AppError(
      `Se superó el límite de intentos. Intenta de nuevo en ${minutes} minutos o recupera tu contraseña por correo.`,
      429,
      'SECURITY_ANSWER_LOCKED',
    );
  }

  if (!(await bcrypt.compare(input.answer, row.answerHash))) {
    const attempts = row.failedAttempts + 1;
    const lock = attempts >= MAX_ANSWER_ATTEMPTS;
    await db
      .update(security_questions)
      .set({
        failed_attempts: lock ? 0 : attempts,
        locked_until: lock ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : null,
      })
      .where(eq(security_questions.user_id, row.userId));
    if (lock) {
      throw new AppError(
        `Se superó el límite de intentos. Intenta de nuevo en ${LOCK_MINUTES} minutos o recupera tu contraseña por correo.`,
        429,
        'SECURITY_ANSWER_LOCKED',
      );
    }
    throw INVALID_ANSWER();
  }

  if (await bcrypt.compare(input.newPassword, row.passwordHash)) {
    throw new BadRequestError(
      'La nueva contraseña debe ser diferente a la anterior.',
      'PASSWORD_REUSED',
    );
  }

  const newHash = await bcrypt.hash(input.newPassword, SALT_ROUNDS);
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ password_hash: newHash, failed_attempts: 0, locked_until: null })
      .where(eq(users.UniqueID, row.userId));
    await tx
      .update(security_questions)
      .set({ failed_attempts: 0, locked_until: null })
      .where(eq(security_questions.user_id, row.userId));
    await tx
      .update(sessions)
      .set({ revoked: true })
      .where(and(eq(sessions.user_id, row.userId), eq(sessions.revoked, false)));
  });

  return { message: 'Contraseña restablecida correctamente.' };
}
