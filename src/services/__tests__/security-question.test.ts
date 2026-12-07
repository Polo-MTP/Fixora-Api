import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestError } from '../../errors/app-error.ts';
import {
  SECURITY_QUESTIONS,
  decoyQuestion,
  normalizeAnswer,
  parseResetWithAnswerInput,
  parseSetQuestionInput,
  questionText,
} from '../../utils/security-question.ts';

describe('pregunta secreta (API-84)', () => {
  it('la respuesta no distingue mayúsculas, acentos ni espacios de más', () => {
    assert.equal(normalizeAnswer('  Firuláis  '), 'firulais');
    assert.equal(normalizeAnswer('San   Pedro de las  COLONIAS'), 'san pedro de las colonias');
    assert.equal(normalizeAnswer('Ñandú'), 'nandu');
  });

  it('cada código del catálogo tiene su texto', () => {
    for (const { code, text } of SECURITY_QUESTIONS) assert.equal(questionText(code), text);
    assert.equal(questionText('color_favorito'), null);
  });

  describe('parseSetQuestionInput', () => {
    it('acepta una pregunta del catálogo con respuesta y contraseña actual', () => {
      const input = parseSetQuestionInput({
        question: 'primera_mascota',
        answer: ' Firuláis ',
        current_password: 'Secreta123',
      });
      assert.deepEqual(input, {
        question: 'primera_mascota',
        answer: 'firulais',
        currentPassword: 'Secreta123',
      });
    });

    it('rechaza preguntas fuera del catálogo, respuestas cortas y sin contraseña', () => {
      const base = { question: 'primera_mascota', answer: 'Firulais', current_password: 'x' };
      assert.throws(() => parseSetQuestionInput({ ...base, question: 'otra' }), BadRequestError);
      assert.throws(() => parseSetQuestionInput({ ...base, answer: ' a ' }), BadRequestError);
      assert.throws(
        () => parseSetQuestionInput({ ...base, current_password: '' }),
        BadRequestError,
      );
      assert.throws(() => parseSetQuestionInput({ ...base, extra: 1 }), BadRequestError);
    });
  });

  describe('parseResetWithAnswerInput', () => {
    it('normaliza el correo y la respuesta', () => {
      const input = parseResetWithAnswerInput({
        email: ' Cliente@Fixora.TEST ',
        answer: 'FIRULÁIS',
        new_password: 'NuevaClave1',
      });
      assert.equal(input.email, 'cliente@fixora.test');
      assert.equal(input.answer, 'firulais');
    });

    it('rechaza correo inválido y contraseña corta', () => {
      assert.throws(
        () => parseResetWithAnswerInput({ email: 'no', answer: 'ab', new_password: 'NuevaClave1' }),
        BadRequestError,
      );
      assert.throws(
        () => parseResetWithAnswerInput({ email: 'a@b.co', answer: 'ab', new_password: 'corta' }),
        BadRequestError,
      );
    });
  });

  it('la pregunta de relleno es siempre la misma para un correo', () => {
    const first = decoyQuestion('nadie@fixora.test', 'secreto');
    assert.equal(decoyQuestion('nadie@fixora.test', 'secreto'), first);
    assert.ok(questionText(first));
  });
});
