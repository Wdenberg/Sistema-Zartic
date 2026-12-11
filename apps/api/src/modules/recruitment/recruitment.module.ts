import type { AppModule } from '../module.js';
import { loadQuestionnaireCatalog } from './questionnaires.js';
import { createRecruitmentUnitOfWork } from './recruitment.repository.js';
import { recruitmentRoutes } from './recruitment.routes.js';
import { RecruitmentService } from './recruitment.service.js';

/** Recrutamento (docs/spec/recrutamento.md). */
export const recruitmentModule: AppModule = {
  name: 'recruitment',
  async register(app, { db, log, clock }) {
    // Catálogo de questionários validado no boot: JSON inválido impede a API de subir.
    const recruitment = new RecruitmentService(createRecruitmentUnitOfWork(db), loadQuestionnaireCatalog(), log, clock);
    await app.register(recruitmentRoutes, { prefix: '/api/recruitment', recruitment });
  },
};
