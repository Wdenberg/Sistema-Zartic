import { articlesModule } from './articles/articles.module.js';
import { auditModule } from './audit/audit.module.js';
import { authModule } from './auth/auth.module.js';
import { catalogModule } from './catalog/catalog.module.js';
import { customersModule } from './customers/customers.module.js';
import { auvoModule } from './integrations/auvo/auvo.module.js';
import type { AppModule } from './module.js';
import { operationsModule } from './operations/operations.module.js';
import { overviewModule } from './overview/overview.module.js';
import { processesModule } from './processes/processes.module.js';
import { projectsModule } from './projects/projects.module.js';
import { recruitmentModule } from './recruitment/recruitment.module.js';
import { reportsModule } from './reports/reports.module.js';
import { serviceAccountsModule } from './service-accounts/service-accounts.module.js';
import { usersModule } from './users/users.module.js';

/**
 * Módulos HTTP da API (ADR-017), um por linha, em ordem alfabética do nome: branches que criam módulos diferentes
 * mexem em linhas diferentes. Módulo novo entra aqui, nunca no `app.ts`. Quem usa um serviço publicado por outro
 * (`ctx.service()`) vem depois dele; se não vier, a API não sobe.
 */
export const appModules: readonly AppModule[] = [
  articlesModule,
  auditModule,
  authModule,
  auvoModule,
  catalogModule,
  customersModule,
  operationsModule,
  overviewModule,
  processesModule,
  projectsModule,
  recruitmentModule,
  reportsModule,
  serviceAccountsModule,
  usersModule,
];
