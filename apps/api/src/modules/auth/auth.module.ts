import type { AppModule } from '../module.js';
import { authRoutes } from './auth.routes.js';

/** Rotas de autenticação e sessão (docs/spec/identidade.md). O `AuthService` vem do núcleo, porque o guard depende dele. */
export const authModule: AppModule = {
  name: 'auth',
  async register(app, { auth, csrf, cookies, secureCookies, clock }) {
    await app.register(authRoutes, { prefix: '/api/auth', auth, csrf, cookies, secureCookies, clock });
  },
};
