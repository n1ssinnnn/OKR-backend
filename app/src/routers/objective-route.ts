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
import {
  createObjectiveCommentRequest,
  listObjectiveCommentsQuery,
  objectiveCommentParams,
} from '../requests/objective-comment';
import { objectiveCommentService, objectiveService } from '../service-di';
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
      const paging = {
        page: Number(query.page),
        perPage: Number(query.perPage),
      };
      const order: OrderingParams<Objective> = {
        orderBy: query.orderBy as keyof Objective,
        orderDirection: query.orderDirection as OrderDirection,
      };
      const filter = {
        cycleId: query.cycleId,
        level: query.level,
        departmentId: query.departmentId,
        ownerId: query.ownerId,
        status: query.status,
        parentObjectiveId: query.parentObjectiveId,
        needsRealignment: query.needsRealignment,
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

  // Replaces the editable fields (title, details, owner, parent); all must be sent
  .put(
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

  // Comments: anyone who can see the objective can read and write them
  .get(
    '/:id/comment',
    async ({ params: { id }, query, authSession }) => {
      const { page, perPage, orderDirection, ...filter } = query;
      return await objectiveCommentService.getComments(
        id,
        { page: Number(page), perPage: Number(perPage) },
        orderDirection as OrderDirection,
        filter,
        getActor(authSession),
      );
    },
    {
      params: objectiveIdParams,
      query: listObjectiveCommentsQuery,
    },
  )

  .post(
    '/:id/comment',
    async ({ params: { id }, body, authSession, set }) => {
      const result = await objectiveCommentService.createComment(id, body, getActor(authSession));
      set.status = 201;
      return result;
    },
    {
      params: objectiveIdParams,
      body: createObjectiveCommentRequest,
    },
  )

  // By the objective's owner, anyone who may manage it, or the comment's author
  .patch(
    '/:id/comment/:commentId/resolve',
    async ({ params: { id, commentId }, authSession }) => {
      return await objectiveCommentService.resolveComment(id, commentId, getActor(authSession));
    },
    {
      params: objectiveCommentParams,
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
