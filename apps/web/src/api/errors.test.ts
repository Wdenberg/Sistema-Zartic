import { describe, expect, it } from 'vitest';
import { ApiError, fieldErrors, isRevisionConflict } from './errors.ts';

const validation = (fields: unknown) =>
  new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: 'Dados inválidos. Revise os campos destacados.', details: { fields }, requestId: 'r' });

describe('fieldErrors', () => {
  it('campos do corpo pelo caminho sem a origem; regra do corpo inteiro em ""', () => {
    const error = validation([
      { field: 'body.name', message: 'Informe o nome.' },
      { field: 'body.permissions.home', message: 'Visão geral é somente leitura.' },
      { field: 'body', message: 'Informe ao menos um campo.' },
      { field: 'querystring.from', message: 'Fora do corpo.' },
    ]);
    expect(fieldErrors(error)).toEqual({ name: 'Informe o nome.', 'permissions.home': 'Visão geral é somente leitura.', '': 'Informe ao menos um campo.' });
    expect(fieldErrors(error, 'querystring')).toEqual({ from: 'Fora do corpo.' });
  });

  it('fica com a primeira mensagem de cada campo e ignora itens fora do formato', () => {
    const error = validation([{ field: 'body.email', message: 'Primeira.' }, { field: 'body.email', message: 'Segunda.' }, { field: 1 }, null, 'x']);
    expect(fieldErrors(error)).toEqual({ email: 'Primeira.' });
  });

  it('outro erro, ou 400 sem details.fields → {}', () => {
    expect(fieldErrors(new ApiError({ status: 409, code: 'CONFLICT', message: 'x', details: { fields: [] }, requestId: null }))).toEqual({});
    expect(fieldErrors(validation(undefined))).toEqual({});
    expect(fieldErrors(new Error('x'))).toEqual({});
  });
});

it('isRevisionConflict: só o 409 REVISION_CONFLICT', () => {
  expect(isRevisionConflict(new ApiError({ status: 409, code: 'REVISION_CONFLICT', message: 'x', requestId: null }))).toBe(true);
  expect(isRevisionConflict(new ApiError({ status: 409, code: 'CONFLICT', message: 'x', requestId: null }))).toBe(false);
  expect(isRevisionConflict(null)).toBe(false);
});
