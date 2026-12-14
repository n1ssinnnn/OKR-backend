import { Elysia } from 'elysia';
import { openapi } from '@elysia/openapi';
import { cors } from '@elysia/cors';
import { auth } from '../../packages/auth/auth';
import { config } from '../../packages/domains/infra';
import { userRoute } from './routers/user-route';
import { objectiveRoute } from './routers/objective-route';
import { keyResultRoute } from './routers/key-result-route';
import { signInRoute, signOutRoute } from './routers/auth-route';
import { requireAuth } from './middleware/require-auth';
import { errorHandler } from './error-handler';

const app = new Elysia()

  // Error handler (must be registered before routes)
  .use(errorHandler)

  // Open API
  .use(
    openapi({
      documentation: {
        tags: [{ name: 'Authentication' }, { name: 'User' }, { name: 'Objective' }],
      },
    }),
  )

  // CORS
  .use(
    cors({
      origin: new URL(config.FRONTEND_URL).origin,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  )

  // mount
  .mount(auth.handler)

  // API routes
  .group('/api/v1', (app) =>
    app
      .use(signInRoute)
      .use(requireAuth)
      .use(signOutRoute)
      .use(userRoute)
      .use(objectiveRoute)
      .use(keyResultRoute),
  )

  .listen(config.PORT);

console.log(`🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`);
