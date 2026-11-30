import { Elysia } from 'elysia';
import { auth } from '../../../packages/auth/auth';
import { Errors } from '../../../packages/domains/errors';
import type { Actor, UserRole } from '../../../packages/domains/entities/user';

export const requireAuth = new Elysia({ name: 'require-auth' })
  // This middleware is installed as a plugin, so mark its hooks as scoped
  // to make them apply to routes registered after `.use(requireAuth)`.
  .derive({ as: 'scoped' }, async ({ request }) => ({
    authSession: await auth.api.getSession({
      headers: request.headers,
    }),
  }))
  .onBeforeHandle({ as: 'scoped' }, ({ authSession }) => {
    if (!authSession) {
      throw new Errors.Unauthorized('Sign-in is required');
    }
  });

type AuthSession = typeof auth.$Infer.Session;

// The signed-in user, for services that decide access from role and department.
// `authSession` is never null after requireAuth; the check only narrows the type.
export const getActor = (authSession: AuthSession | null): Actor => {
  if (!authSession) {
    throw new Errors.Unauthorized('Sign-in is required');
  }
  const { id, role, departmentId } = authSession.user;
  // The user table types role as UserRole; Better Auth's session types it as string
  return { id, role: role as UserRole, departmentId };
};
