import { createHmac } from 'node:crypto';
import { BadRequestError } from '../errors/app-error.ts';

/** Preguntas que se pueden elegir. Se guardan por su código. */
export const SECURITY_QUESTIONS = [
  { code: 'primera_mascota', text: '¿Cómo se llamaba tu primera mascota?' },
  { code: 'ciudad_nacimiento_madre', text: '¿En qué ciudad nació tu mamá?' },
  { code: 'escuela_primaria', text: '¿Cómo se llamaba tu escuela primaria?' },
  { code: 'apodo_infancia', text: '¿Cuál era tu apodo de niño?' },
  { code: 'mejor_amigo_infancia', text: '¿Cómo se llamaba tu mejor amigo de la infancia?' },
  { code: 'calle_infancia', text: '¿En qué calle vivías de niño?' },
] as const;

export type SecurityQuestionCode = (typeof SECURITY_QUESTIONS)[number]['code'];

export const ANSWER_MIN = 2;
export const ANSWER_MAX = 100;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX_BYTES = 72;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function questionText(code: string): string | null {
  return SECURITY_QUESTIONS.find((question) => question.code === code)?.text ?? null;
}

/**
 * Normaliza la respuesta para que no importen mayúsculas, acentos ni espacios de más:
 * «  Firulais » y «firuláis» valen lo mismo.
 */
export function normalizeAnswer(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function plainObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestError('El cuerpo de la solicitud no es válido.', 'VALIDATION_ERROR');
  }
  return raw as Record<string, unknown>;
}

function noExtraKeys(body: Record<string, unknown>, allowed: string[]): void {
  const extra = Object.keys(body).filter((key) => !allowed.includes(key));
  if (extra.length) {
    throw new BadRequestError(`Campos no permitidos: ${extra.join(', ')}.`, 'VALIDATION_ERROR');
  }
}

function parseAnswer(value: unknown): string {
  if (typeof value !== 'string') {
    throw new BadRequestError('answer es obligatorio.', 'VALIDATION_ERROR');
  }
  const answer = normalizeAnswer(value);
  if (answer.length < ANSWER_MIN || answer.length > ANSWER_MAX) {
    throw new BadRequestError(
      `La respuesta debe tener entre ${ANSWER_MIN} y ${ANSWER_MAX} caracteres.`,
      'VALIDATION_ERROR',
    );
  }
  return answer;
}

export function parseEmail(value: unknown): string {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email || email.length > 255 || !EMAIL_PATTERN.test(email)) {
    throw new BadRequestError('El correo electrónico no es válido.', 'INVALID_EMAIL');
  }
  return email;
}

function parseNewPassword(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length < PASSWORD_MIN ||
    Buffer.byteLength(value, 'utf8') > PASSWORD_MAX_BYTES
  ) {
    throw new BadRequestError(
      `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres y no superar ${PASSWORD_MAX_BYTES} bytes.`,
      'INVALID_PASSWORD',
    );
  }
  return value;
}

/** PUT /api/me/security-question */
export function parseSetQuestionInput(raw: unknown) {
  const body = plainObject(raw);
  noExtraKeys(body, ['question', 'answer', 'current_password']);
  if (typeof body.question !== 'string' || !questionText(body.question)) {
    throw new BadRequestError(
      `question debe ser uno de: ${SECURITY_QUESTIONS.map((q) => q.code).join(', ')}.`,
      'VALIDATION_ERROR',
    );
  }
  if (typeof body.current_password !== 'string' || !body.current_password) {
    throw new BadRequestError('current_password es obligatorio.', 'VALIDATION_ERROR');
  }
  return {
    question: body.question as SecurityQuestionCode,
    answer: parseAnswer(body.answer),
    currentPassword: body.current_password,
  };
}

/** POST /api/auth/reset-password/question */
export function parseResetWithAnswerInput(raw: unknown) {
  const body = plainObject(raw);
  noExtraKeys(body, ['email', 'answer', 'new_password']);
  return {
    email: parseEmail(body.email),
    answer: parseAnswer(body.answer),
    newPassword: parseNewPassword(body.new_password),
  };
}

/**
 * Pregunta que se muestra cuando el correo no existe o no tiene pregunta: siempre la misma para
 * ese correo, para que la respuesta no revele qué cuentas existen.
 */
export function decoyQuestion(email: string, secret: string): SecurityQuestionCode {
  const digest = createHmac('sha256', secret).update(email).digest();
  return SECURITY_QUESTIONS[digest[0]! % SECURITY_QUESTIONS.length]!.code;
}
