import { describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors.js';
import financeJson from './finance-questionnaire-banks.json' with { type: 'json' };
import catalogJson from './questionnaire-catalog.json' with { type: 'json' };
import { analyzeQuestionnaire, loadQuestionnaireCatalog, QuestionnaireMessages, questionnaireId } from './questionnaires.js';

type RoleJson = { schema: string; questions: unknown[]; key: { scores: number[] }[] };
type FinanceQuestionJson = { id: string; options?: unknown[]; correct?: number | string };

const roles = catalogJson as unknown as Record<string, RoleJson>;
const banks = financeJson as unknown as Record<string, FinanceQuestionJson[]>;
const catalog = loadQuestionnaireCatalog();
const analyze = (input: unknown) => analyzeQuestionnaire(catalog, input);

/** Arquivo de respostas de uma vaga com o gabarito (mesmo fixture dos testes da versão Sites). */
function roleResponse(role: string) {
  const c = roles[role] as RoleJson;
  return {
    schema: c.schema,
    vaga: role,
    nome: 'Pessoa de teste',
    data: '2026-11-17',
    respostas: c.key.map((k) => ({ best: 'ABCD'[k.scores.indexOf(4)], worst: 'ABCD'[k.scores.indexOf(1)] })),
    caso: 'Exemplo fictício de revisão da decisão.',
    relato: 'Exemplo fictício de comunicação.',
  };
}

function financeResponse(version: string) {
  return {
    version,
    name: 'Teste financeiro',
    started: '2026-11-17T12:00:00Z',
    answers: Object.fromEntries((banks[version] ?? []).map((q) => [q.id, q.options ? q.correct : 'Resposta aberta de teste'])),
  };
}

function rejection(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('esperava rejeição');
}

describe('catálogo de questionários', () => {
  it('lista as 7 vagas na ordem da versão Sites, com contagem e link da prova', () => {
    expect(catalog.summaries.map((s) => s.id)).toEqual(['manutencao', 'instalacao', 'aux_instalacao', 'adm_olinda', 'adm_paiva', 'supervisor', 'financeiro']);
    expect(catalog.summaries[0]).toEqual({ id: 'manutencao', title: 'Técnico de Manutenção', version: 'V7 existente', count: 62, url: '/questionarios/index.html?vaga=manutencao' });
    expect(catalog.summaries.at(-1)).toEqual({ id: 'financeiro', title: 'Analista Administrativo/Financeiro', version: 'FIN-2 existente', count: 24, url: '/questionarios/financeiro.html' });
  });

  it('recusa catálogo inválido no boot: gabarito incompleto, gabarito financeiro inexistente, vaga ausente', () => {
    const shortKey = structuredClone(catalogJson) as unknown as Record<string, RoleJson>;
    (shortKey.manutencao as RoleJson).key.pop();
    expect(() => loadQuestionnaireCatalog(shortKey)).toThrow();

    const badFinance = structuredClone(financeJson) as unknown as Record<string, FinanceQuestionJson[]>;
    const optionQuestion = (badFinance['ZARTIC-FIN-1'] as FinanceQuestionJson[]).find((q) => q.options) as FinanceQuestionJson;
    optionQuestion.correct = 99;
    expect(() => loadQuestionnaireCatalog(catalogJson, badFinance)).toThrow(/Gabarito inválido/);

    const { supervisor: _removed, ...withoutSupervisor } = roles;
    expect(() => loadQuestionnaireCatalog(withoutSupervisor)).toThrow(/Vaga ausente/);
  });
});

describe('analyzeQuestionnaire (porte de lib/questionnaires.ts)', () => {
  for (const role of Object.keys(roles)) {
    it(`${role}: gabarito = 100%; inversão = 0%; melhor = pior é recusado`, () => {
      const x = roleResponse(role);
      const a = analyze(x);
      expect(a.score).toBe(100);
      expect(a.exact).toBe((roles[role] as RoleJson).questions.length);
      expect(a.totalQuestions).toBe((roles[role] as RoleJson).questions.length);
      expect(a.reviewStatus).toBe('A revisar');
      expect(a.scope).toBe('Pontuação situacional; respostas abertas pendentes de avaliação humana.');

      const bad = structuredClone(x);
      (bad.respostas[0] as { worst: string | undefined }).worst = bad.respostas[0]?.best;
      expect(rejection(() => analyze(bad)).message).toBe('Escolhas inválidas na questão 1');

      const low = structuredClone(x);
      low.respostas = low.respostas.map((r) => ({ best: r.worst, worst: r.best }));
      expect(analyze(low).score).toBe(0);
    });
  }

  for (const version of ['ZARTIC-FIN-1', 'ZARTIC-FIN-2']) {
    it(`${version}: 40 pontos objetivos, 8 respostas abertas com critérios; arquivo parcial é recusado`, () => {
      const x = financeResponse(version);
      const a = analyze(x);
      expect(a.points).toBe(40);
      expect(a.max).toBe(40);
      expect(a.score).toBe(100);
      expect(a.open).toHaveLength(8);
      expect(a.open[0]?.criteria?.length).toBeGreaterThan(0);
      expect(a.role).toBe('financeiro');
      expect(a.title).toBe('Analista Administrativo/Financeiro');
      expect(a.scope).toBe('Pontuação objetiva sobre 40 pontos; práticas pendentes de avaliação humana.');
      expect(rejection(() => analyze({ ...x, partial: true })).message).toBe(QuestionnaireMessages.partial);
    });
  }

  it('resposta financeira ausente ou fora das alternativas → mensagem com o id da questão', () => {
    const x = financeResponse('ZARTIC-FIN-2');
    expect(rejection(() => analyze({ ...x, answers: { ...x.answers, Q1: 'nao-existe' } })).message).toBe('Resposta ausente ou inválida: Q1');
    const fin1 = financeResponse('ZARTIC-FIN-1');
    expect(rejection(() => analyze({ ...fin1, answers: { ...fin1.answers, Q2: 7 } })).message).toBe('Resposta ausente ou inválida: Q2');
    expect(rejection(() => analyze({ ...x, answers: [] })).message).toBe(QuestionnaireMessages.financeAnswersMissing);
  });

  it('recusa arquivo inválido, vaga/versão incompatível, quantidade errada, nome/data e respostas abertas', () => {
    expect(rejection(() => analyze(null)).message).toBe(QuestionnaireMessages.invalidFile);
    expect(rejection(() => analyze([roleResponse('manutencao')])).message).toBe(QuestionnaireMessages.invalidFile);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), schema: 'unknown' })).message).toBe(QuestionnaireMessages.incompatible);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), vaga: 'constructor' })).message).toBe(QuestionnaireMessages.incompatible);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), respostas: [] })).message).toBe(QuestionnaireMessages.answerCount);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), nome: ' ' })).message).toBe(QuestionnaireMessages.nameOrDate);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), data: 'ontem' })).message).toBe(QuestionnaireMessages.nameOrDate);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), caso: '   ' })).message).toBe(QuestionnaireMessages.openIncomplete);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), relato: 'x'.repeat(12001) })).message).toBe(QuestionnaireMessages.invalidText);
    expect(rejection(() => analyze({ ...roleResponse('manutencao'), nome: 42 })).message).toBe(QuestionnaireMessages.invalidText);
    // Erro de negócio é 400 VALIDATION_ERROR (o service junta o número do arquivo).
    const error = rejection(() => analyze({}));
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('VALIDATION_ERROR');
  });

  it('competências do pior para o melhor percentual e resumo com as 3 a explorar', () => {
    const x = roleResponse('supervisor');
    x.respostas[0] = { best: x.respostas[0]?.worst, worst: x.respostas[0]?.best };
    const a = analyze(x);
    const percents = a.dimensions.map((d) => d.percent);
    expect(percents).toEqual([...percents].sort((p, q) => p - q));
    expect(a.summary).toMatch(/^9\/10 correspondências exatas\. Explorar em entrevista: .+ \(\d+%\)/);
    expect(a.details[0]).toMatchObject({ number: 1, max: 6, points: 0, exact: false });
    expect(a.details[0]?.options).toHaveLength(4);
  });
});

describe('questionnaireId', () => {
  it('SHA-256 hex das respostas normalizadas, igual ao crypto.subtle da versão Sites', async () => {
    const a = analyze(roleResponse('instalacao'));
    expect(Object.keys(a.response)).toEqual(['schema', 'role', 'name', 'date', 'answers', 'open']);
    const legacy = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(a.response)))).toString('hex');
    expect(questionnaireId(a)).toBe(legacy);
    expect(questionnaireId(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(questionnaireId(analyze(roleResponse('instalacao')))).toBe(questionnaireId(a));
    expect(questionnaireId(analyze({ ...roleResponse('instalacao'), nome: 'Outra pessoa' }))).not.toBe(questionnaireId(a));
  });
});
