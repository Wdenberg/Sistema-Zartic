import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireService, requireUser, type RouteAccess } from '../access/guard.plugin.js';
import { questionnaireSummarySchema } from './questionnaires.js';
import {
  assessmentIdParamsSchema,
  assessmentSchema,
  candidateIdParamsSchema,
  candidateSchema,
  createCandidateBodySchema,
  importCandidatesBodySchema,
  importCandidatesResultSchema,
  importQuestionnairesBodySchema,
  importQuestionnairesResultSchema,
  listRecruitmentQuerySchema,
  recruitmentListSchema,
  reviewAssessmentBodySchema,
  saveSettingsBodySchema,
  settingsSchema,
  updateCandidateBodySchema,
} from './recruitment.schemas.js';
import type { RecruitmentService } from './recruitment.service.js';

export interface RecruitmentRoutesOptions {
  recruitment: RecruitmentService;
}

/** RN-50 e SPEC §8.1: lotes de recrutamento até 4 MiB (o padrão da API é 2 MiB). */
export const RECRUITMENT_BATCH_LIMIT_BYTES = 4 * 1024 * 1024;

/** RNF-04: lotes contados por principal, além do limite global por IP. Usuário importa questionários; o robô, candidatos. */
export const QUESTIONNAIRE_IMPORT_RATE_LIMIT = { max: 10, timeWindow: '1 minute' };
export const CANDIDATE_IMPORT_RATE_LIMIT = { max: 60, timeWindow: '1 minute' };

/** RF-61: só contas de serviço com `recruitment:import`. Usuário, mesmo com `recruitment:edit`, recebe 403. */
export const importAccess: RouteAccess = { scopes: { allOf: ['recruitment:import'] }, principals: ['service'] };

const tags = ['Recrutamento'];

/** `/api/recruitment` — docs/spec/recrutamento.md, RF-60/61. */
export const recruitmentRoutes: FastifyPluginAsyncZod<RecruitmentRoutesOptions> = async (app, { recruitment }) => {
  app.get(
    '',
    {
      config: { access: can('recruitment:view') },
      schema: {
        tags,
        summary: 'Listar itens do recrutamento',
        description:
          'Candidatos, avaliações de questionários, seleções e histórico de importações, do mais recente para o mais antigo ' +
          '(`updatedAt`). `kind` filtra por tipo. Paginação por cursor opaco: repita com `cursor = nextCursor` até vir `null`.',
        querystring: listRecruitmentQuerySchema,
        response: { 200: recruitmentListSchema, ...stdErrors },
      },
    },
    async (request) => recruitment.list(requireUser(request), request.query),
  );

  app.get(
    '/questionnaires',
    {
      config: { access: can('recruitment:view') },
      schema: {
        tags,
        summary: 'Questionários por vaga',
        description: 'Catálogo dos questionários (versão Sites), com o link da prova estática no front.',
        response: { 200: z.object({ items: z.array(questionnaireSummarySchema) }).meta({ id: 'QuestionnaireList' }), ...stdErrors },
      },
    },
    async () => recruitment.questionnaires(),
  );

  app.post(
    '/candidates',
    {
      config: { access: can('recruitment:edit') },
      schema: {
        tags,
        summary: 'Cadastrar candidato',
        description:
          'Cadastro manual, na etapa "A revisar". `selection`, se informada, precisa existir (400). Critérios ausentes ficam a confirmar.',
        body: createCandidateBodySchema,
        response: { 201: candidateSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await recruitment.createCandidate(requireUser(request), request.body)),
  );

  app.patch(
    '/candidates/:id',
    {
      config: { access: can('recruitment:edit') },
      schema: {
        tags,
        summary: 'Revisar candidato',
        description:
          'Atualização parcial da revisão humana: etapa, observações e distâncias até as bases. Exige a `revision` atual ' +
          '(409 `REVISION_CONFLICT`). "Não avançar" e "Contratado" exigem justificativa; distância informada exige a fonte/rota e a data (RN-52).',
        params: candidateIdParamsSchema,
        body: updateCandidateBodySchema,
        response: { 200: candidateSchema, 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => recruitment.updateCandidate(requireUser(request), request.params.id, request.body),
  );

  app.post(
    '/questionnaires/import',
    {
      config: { access: can('recruitment:edit'), principalRateLimit: QUESTIONNAIRE_IMPORT_RATE_LIMIT },
      bodyLimit: RECRUITMENT_BATCH_LIMIT_BYTES,
      schema: {
        tags,
        summary: 'Importar respostas de questionários',
        description:
          'De 1 a 20 arquivos JSON de respostas, em lote de até 4 MiB (RN-50). Todos são analisados antes de gravar: um arquivo ' +
          'inválido recusa o lote (400, com cada arquivo em `details.fields`). Reimportação idêntica conta em `existing` e preserva a revisão.',
        body: importQuestionnairesBodySchema,
        response: { 200: importQuestionnairesResultSchema, 413: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => recruitment.importQuestionnaires(requireUser(request), request.body),
  );

  app.post(
    '/assessments/:id/review',
    {
      config: { access: can('recruitment:edit') },
      schema: {
        tags,
        summary: 'Revisar avaliação de questionário',
        description: 'Exige a `revision` atual (409). "Revisado" exige as evidências e a avaliação das respostas abertas em `notes`.',
        params: assessmentIdParamsSchema,
        body: reviewAssessmentBodySchema,
        response: { 200: assessmentSchema, 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => recruitment.reviewAssessment(requireUser(request), request.params.id, request.body),
  );

  app.get(
    '/settings',
    {
      config: { access: can('recruitment:view') },
      schema: {
        tags,
        summary: 'Bases da vaga',
        description: 'Endereços das bases usadas na distância do candidato. Antes de salvar, vêm vazios e com `revision = null`.',
        response: { 200: settingsSchema, ...stdErrors },
      },
    },
    async (request) => recruitment.getSettings(requireUser(request)),
  );

  app.put(
    '/settings',
    {
      config: { access: can('recruitment:edit') },
      schema: {
        tags,
        summary: 'Salvar bases da vaga',
        description: 'Sem `revision` cria (já existe → 409); com `revision` atualiza se for a atual (409 se divergir). O raio é fixo em 10 km.',
        body: saveSettingsBodySchema,
        response: { 200: settingsSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => recruitment.saveSettings(requireUser(request), request.body),
  );

  app.post(
    '/import',
    {
      config: { access: importAccess, principalRateLimit: CANDIDATE_IMPORT_RATE_LIMIT },
      bodyLimit: RECRUITMENT_BATCH_LIMIT_BYTES,
      schema: {
        tags,
        summary: 'Importar candidatos (robô)',
        description:
          'Só contas de serviço (`Authorization: Bearer zsk_…`). Substitui `/api/recruitment-service` da versão Sites. Até 250 ' +
          'candidatos por lote, validados inteiros antes de gravar. Idempotente por (seleção, id externo): candidato já importado ' +
          'fica como está (RN-53). Cada chamada entra no histórico de importações.',
        body: importCandidatesBodySchema,
        response: { 200: importCandidatesResultSchema, 413: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => recruitment.importCandidates(requireService(request), request.body),
  );
};
