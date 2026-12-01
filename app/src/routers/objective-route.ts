import { Elysia } from 'elysia';
import type { Objective } from '../../../packages/domains/entities/objective';
import type {
  AllKeys,
  OrderDirection,
  OrderingParams,
} from '../../../packages/domains/entities/common';
import type { ObjectiveFilter } from '../../../packages/domains/dto/objective';
import type { ObjectiveCommentFilter } from '../../../packages/domains/dto/objective-comment';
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
      const filter: AllKeys<ObjectiveFilter> = {
        cycleId: query.cycleId,
        level: query.level,
        departmentId: query.departmentId,
        ownerId: query.ownerId,
        status: query.status,
        parentObjectiveId: query.parentObjectiveId,
        needsRealignment: query.needsRealignment,
      };
      const result = await objectiveService.getAllObjectives(
        paging,
        order,
        filter,
        getActor(authSession),
      );
      return result;
    },
    {
      query: listObjectivesQuery,
    },
  )

  .get(
    '/:id',
    async ({ params: { id }, authSession }) => {
      const result = await objectiveService.getObjectiveById(id, getActor(authSession));
      return result;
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
      const result = await objectiveService.updateObjective(id, body, getActor(authSession));
      return result;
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
      const result = await objectiveService.changeObjectiveStatus(
        id,
        status,
        getActor(authSession),
      );
      return result;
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
      const paging = {
        page: Number(query.page),
        perPage: Number(query.perPage),
      };
      const orderDirection = query.orderDirection as OrderDirection;
      const filter: AllKeys<ObjectiveCommentFilter> = {
        resolved: query.resolved,
      };
      const result = await objectiveCommentService.getComments(
        id,
        paging,
        orderDirection,
        filter,
        getActor(authSession),
      );
      return result;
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
      const result = await objectiveCommentService.resolveComment(
        id,
        commentId,
        getActor(authSession),
      );
      return result;
    },
    {
      params: objectiveCommentParams,
    },
  )

  // Soft delete; returns the children that were unlinked so the client can tell their owners
  .delete(
    '/:id',
    async ({ params: { id }, authSession }) => {
      const result = await objectiveService.deleteObjective(id, getActor(authSession));
      return result;
    },
    {
      params: objectiveIdParams,
    },
  );
