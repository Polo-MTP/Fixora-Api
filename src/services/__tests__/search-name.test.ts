import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { BadRequestError } from '../../errors/app-error.ts';
import { matchesName, normalizeText, parseNameQuery } from '../search.rules.ts';

describe('API-68: buscar sucursales por nombre', () => {
  it('compara sin acentos, mayúsculas ni espacios de más', () => {
    assert.equal(normalizeText('  Plomería   PRUEBA '), 'plomeria prueba');
    assert.equal(parseNameQuery('  Cerrajería  '), 'cerrajeria');
  });

  it('cada palabra debe estar en el nombre del negocio o de la sucursal', () => {
    const names = ['Plomería Prueba', 'Matriz'];
    assert.equal(matchesName('plomeria', names), true);
    assert.equal(matchesName('prueba matriz', names), true);
    assert.equal(matchesName('plom prue', names), true);
    assert.equal(matchesName('plomeria directa', names), false);
    assert.equal(matchesName('matriz', ['Laura Méndez', null]), false);
  });

  it('sin texto no filtra y rechaza lo que no es texto o es muy largo', () => {
    assert.equal(parseNameQuery(undefined), null);
    assert.equal(parseNameQuery('   '), null);
    assert.throws(() => parseNameQuery(5), BadRequestError);
    assert.throws(() => parseNameQuery('a'.repeat(101)), BadRequestError);
  });
});
