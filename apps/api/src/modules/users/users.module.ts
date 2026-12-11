import type { AppModule } from '../module.js';
import { createUsersUnitOfWork } from './users.repository.js';
import { usersRoutes } from './users.routes.js';
import { UsersService } from './users.service.js';

/** Usuários e convites (docs/spec/identidade.md). */
export const usersModule: AppModule = {
  name: 'users',
  async register(app, { db, auth, cache, mailer, env, log, clock }) {
    const users = new UsersService(
      createUsersUnitOfWork(db),
      auth,
      cache,
      mailer,
      { publicAppUrl: env.PUBLIC_APP_URL, inviteTtlSeconds: env.INVITE_TTL_SECONDS },
      log,
      clock,
    );
    await app.register(usersRoutes, { prefix: '/api/admin/users', users });
  },
};
