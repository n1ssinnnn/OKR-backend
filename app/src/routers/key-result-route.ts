import { Elysia } from 'elysia';
import {
  changeKeyResultStatusRequest,
  createKeyResultRequest,
  keyResultIdParams,
  updateKeyResultRequest,
} from '../requests/key-result';
import { keyResultService } from '../service-di';
import { getActor, requireAuth } from '../middleware/require-auth';

// Key results are listed with their objective (GET /objective/:id).
// Who may see or change one is decided by its objective, in KeyResultService.
export const keyResultRoute = new Elysia({
  prefix: '/key-result',
  detail: {
    tags: ['Key Result'],
  },
})
  // Provides the typed `authSession` the actor is taken from
  .use(requireAuth)

  .post(
    '/',
    async ({ body, authSession, set }) => {
      const result = await keyResultService.createKeyResult(body, getActor(authSession));
      set.status = 201;
      return result;
    },
    {
      body: createKeyResultRequest,
    },
  )

  .get(
    '/:id',
    async ({ params: { id }, authSession }) => {
      const result = await keyResultService.getKeyResultById(id, getActor(authSession));
      return result;
    },
    {
      params: keyResultIdParams,
    },
  )

  // Replaces the editable fields; all must be sent. startValue is fixed after the first check-in.
  .put(
    '/:id',
    async ({ params: { id }, body, authSession }) => {
      const result = await keyResultService.updateKeyResult(id, body, getActor(authSession));
      return result;
    },
    {
      params: keyResultIdParams,
      body: updateKeyResultRequest,
    },
  )

  // Forward only: active → done | cancelled
  .patch(
    '/:id/status',
    async ({ params: { id }, body: { status }, authSession }) => {
      const result = await keyResultService.changeKeyResultStatus(
        id,
        status,
        getActor(authSession),
      );
      return result;
    },
    {
      params: keyResultIdParams,
      body: changeKeyResultStatusRequest,
    },
  )

  // Soft delete; returns the objective's recomputed progress
  .delete(
    '/:id',
    async ({ params: { id }, authSession }) => {
      const result = await keyResultService.deleteKeyResult(id, getActor(authSession));
      return result;
    },
    {
      params: keyResultIdParams,
    },
  );
