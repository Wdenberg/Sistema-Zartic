import { describe, expect, it } from 'vitest';
import { EnvValidationError } from '../config/env.js';
import { AuvoError } from '../modules/integrations/auvo/auvo.client.js';
import { Errors } from '../shared/errors.js';
import { reportCliError } from './_shared.js';

function report(error: unknown) {
  const stderr: string[] = [];
  const logs: { level: 'warn' | 'error'; msg: string }[] = [];
  reportCliError(error, {
    log: { warn: (_obj: object, msg?: string) => logs.push({ level: 'warn', msg: msg ?? '' }), error: (_obj: object, msg?: string) => logs.push({ level: 'error', msg: msg ?? '' }) },
    writeError: (line) => stderr.push(line),
    connectionHint: 'não foi possível conectar ao banco.',
  });
  return { stderr, logs };
}

describe('cli: erro do comando em mensagem ao operador', () => {
  it('recusa do Auvo (UPSTREAM_ERROR): a mensagem em PT-BR, e a causa no log', () => {
    const result = report(new AuvoError('O Auvo recusou a consulta de chamados (HTTP 500).', { resource: 'tickets', upstreamStatus: 500, page: 2 }));
    expect(result.stderr).toEqual(['Erro: O Auvo recusou a consulta de chamados (HTTP 500).']);
    expect(result.logs).toEqual([{ level: 'warn', msg: 'cli_dependency_unavailable' }]);
  });

  it('erro de entrada: a mensagem e os campos, sem log', () => {
    const result = report(Errors.validation('Dados inválidos.', { fields: [{ field: 'email', message: 'E-mail inválido.' }] }));
    expect(result.stderr).toEqual(['Erro: Dados inválidos.', '  - email: E-mail inválido.']);
    expect(result.logs).toEqual([]);
  });

  it('indisponibilidade: a mensagem, e a causa no log', () => {
    const result = report(Errors.unavailable('A configuração segura da conexão está indisponível.'));
    expect(result.stderr).toEqual(['Erro: A configuração segura da conexão está indisponível.']);
    expect(result.logs).toEqual([{ level: 'warn', msg: 'cli_dependency_unavailable' }]);
  });

  it('configuração inválida: a mensagem da validação', () => {
    expect(report(new EnvValidationError(['DATABASE_URL: obrigatório'])).stderr).toEqual(['Configuração inválida:\n  - DATABASE_URL: obrigatório']);
  });

  it('dependência que não responde: a orientação ao operador', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' });
    expect(report(new Error('falha', { cause: refused })).stderr).toEqual(['Erro: não foi possível conectar ao banco.']);
  });

  it('erro inesperado: mensagem genérica, sem o detalhe técnico, e o erro no log', () => {
    const result = report(new Error('detalhe interno com /caminho/do/servidor'));
    expect(result.stderr).toEqual(['Erro inesperado. Veja o log acima.']);
    expect(result.stderr.join('\n')).not.toContain('/caminho/do/servidor');
    expect(result.logs).toEqual([{ level: 'error', msg: 'cli_failed' }]);
  });
});
