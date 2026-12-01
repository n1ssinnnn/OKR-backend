import { Elysia } from 'elysia';
import type { OrderDirection } from '../../../packages/domains/entities/common';
import {
  changeKeyResultStatusRequest,
  createCheckInRequest,
  createKeyResultRequest,
  keyResultIdParams,
  listCheckInsQuery,
  reallocateWeightsRequest,
  updateKeyResultRequest,
} from '../requests/key-result';
import { checkInService, keyResultService } from '../service-di';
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

  // Rebalance the weights of all the objective's key results at once (must total 100)
  .put(
    '/weights',
    async ({ body, authSession }) => {
      const result = await keyResultService.reallocateWeights(body, getActor(authSession));
      return result;
    },
    {
      body: reallocateWeightsRequest,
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

  // Check-ins: anyone who can see the objective can read them (newest first by default)
  .get(
    '/:id/check-in',
    async ({ params: { id }, query, authSession }) => {
      const paging = {
        page: Number(query.page),
        perPage: Number(query.perPage),
      };
      const result = await checkInService.getCheckIns(
        id,
        paging,
        query.orderDirection as OrderDirection,
        getActor(authSession),
      );
      return result;
    },
    {
      params: keyResultIdParams,
      query: listCheckInsQuery,
    },
  )

  // By the key result's owner or anyone who may manage its objective; returns the
  // check-in, the updated key result and the objective's recomputed progress
  .post(
    '/:id/check-in',
    async ({ params: { id }, body, authSession, set }) => {
      const result = await checkInService.createCheckIn(id, body, getActor(authSession));
      set.status = 201;
      return result;
    },
    {
      params: keyResultIdParams,
      body: createCheckInRequest,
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
