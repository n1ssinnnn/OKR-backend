import { Elysia } from 'elysia';
import type { Objective } from '../../../packages/domains/entities/objective';
import type { OrderDirection, OrderingParams } from '../../../packages/domains/entities/common';
import {
  createObjectiveRequest,
  listObjectivesQuery,
  changeObjectiveStatusRequest,
  objectiveIdParams,
  updateObjectiveRequest,
} from '../requests/objective';
import { objectiveService } from '../service-di';
import { getActor, requireAuth } from '../middleware/require-auth';

// Who may see or manage which objective is decided in ObjectiveService,
// because it depends on the objective's level and department, not only on the role.
export const objectiveRoute = new Elysia({
  prefix: '/objective',
  detail: {
    tags: ['Objective'],
  },
})
  // Provides the typed `authSession` the actor is taken from
  .use(requireAuth)

  .get(
    '/',
    async ({ query, authSession }) => {
      const { page, perPage, orderBy, orderDirection, ...filter } = query;
      const paging = { page: Number(page), perPage: Number(perPage) };
      const order: OrderingParams<Objective> = {
        orderBy: orderBy as keyof Objective,
        orderDirection: orderDirection as OrderDirection,
      };
      return await objectiveService.getAllObjectives(paging, order, filter, getActor(authSession));
    },
    {
      query: listObjectivesQuery,
    },
  )

  .get(
    '/:id',
    async ({ params: { id }, authSession }) => {
      return await objectiveService.getObjectiveById(id, getActor(authSession));
    },
    {
      params: objectiveIdParams,
    },
  )

  .post(
    '/',
    async ({ body, authSession, set }) => {
      const result = await objectiveService.createObjective(body, getActor(authSession));
      set.status = 201;
      return result;
    },
    {
      body: createObjectiveRequest,
    },
  )

  // Partial update: only the fields sent are changed
  .patch(
    '/:id',
    async ({ params: { id }, body, authSession }) => {
      return await objectiveService.updateObjective(id, body, getActor(authSession));
    },
    {
      params: objectiveIdParams,
      body: updateObjectiveRequest,
    },
  )

  // Forward only: draft → active → completed, draft/active → cancelled
  .patch(
    '/:id/status',
    async ({ params: { id }, body: { status }, authSession }) => {
      return await objectiveService.changeObjectiveStatus(id, status, getActor(authSession));
    },
    {
      params: objectiveIdParams,
      body: changeObjectiveStatusRequest,
    },
  )

  // Soft delete; returns the children that were unlinked so the client can tell their owners
  .delete(
    '/:id',
    async ({ params: { id }, authSession }) => {
      return await objectiveService.deleteObjective(id, getActor(authSession));
    },
    {
      params: objectiveIdParams,
    },
  );
