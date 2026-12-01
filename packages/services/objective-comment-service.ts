import type { OrderDirection, PagingParams, PagingResult } from '../domains/entities/common';
import type { Objective } from '../domains/entities/objective';
import type { ObjectiveComment } from '../domains/entities/objective-comment';
import type { Actor } from '../domains/entities/user';
import type {
  CreateObjectiveCommentRequest,
  ObjectiveCommentFilter,
} from '../domains/dto/objective-comment';
import { Errors } from '../domains/errors';
import type { ObjectiveCommentRepository } from '../repositories/objective-comment-repo';
import type { ObjectiveRepository } from '../repositories/objective-repo';
import { canManageObjective, canViewObjective } from './objective-access';

// Comments let people who may not edit an objective (e.g. executives on individual
// objectives) tell its owner what to change. Anyone who can see the objective can
// read and write them, whatever its status or cycle.
export class ObjectiveCommentService {
  constructor(
    private readonly commentRepo: ObjectiveCommentRepository,
    private readonly objectiveRepo: ObjectiveRepository,
  ) {}

  async getComments(
    objectiveId: string,
    paging: PagingParams,
    orderDirection: OrderDirection,
    filter: ObjectiveCommentFilter,
    actor: Actor,
  ): Promise<PagingResult<ObjectiveComment>> {
    try {
      await this.getVisibleObjective(objectiveId, actor);
      const result = await this.commentRepo.findByObjectiveId(
        objectiveId,
        paging,
        orderDirection,
        filter,
      );
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to get comments');
    }
  }

  async createComment(
    objectiveId: string,
    input: CreateObjectiveCommentRequest,
    actor: Actor,
  ): Promise<ObjectiveComment> {
    try {
      await this.getVisibleObjective(objectiveId, actor);
      const result = await this.commentRepo.create(objectiveId, input.body.trim(), actor.id);
      return result;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to create comment');
    }
  }

  // Resolved by the objective's owner (who acted on it), anyone who may manage the
  // objective, or the comment's author (who is satisfied with the change).
  async resolveComment(
    objectiveId: string,
    commentId: string,
    actor: Actor,
  ): Promise<ObjectiveComment> {
    try {
      const objective = await this.getVisibleObjective(objectiveId, actor);

      const comment = await this.commentRepo.findById(commentId);
      if (!comment || comment.objectiveId !== objectiveId) {
        throw new Errors.NotFound('Comment not found');
      }

      const allowed =
        objective.ownerId === actor.id ||
        comment.createdBy === actor.id ||
        canManageObjective(actor, objective);
      if (!allowed) {
        throw new Errors.Forbidden(
          "Only the objective's owner, its managers or the comment's author can resolve it",
        );
      }

      if (!(await this.commentRepo.resolve(commentId, actor.id))) {
        throw new Errors.Conflict('Comment is already resolved');
      }

      const resolved = await this.commentRepo.findById(commentId);
      if (!resolved)
        throw new Errors.InternalServerError('Resolved comment could not be read back');
      return resolved;
    } catch (error: unknown) {
      throw this.toServiceError(error, 'Failed to resolve comment');
    }
  }

  // Deleted objectives and objectives the actor may not see get 404
  private async getVisibleObjective(id: string, actor: Actor): Promise<Objective> {
    const objective = await this.objectiveRepo.findById(id);
    if (!objective || !canViewObjective(actor, objective)) {
      throw new Errors.NotFound('Objective not found');
    }
    return objective;
  }

  private toServiceError(error: unknown, fallbackMessage: string): Errors.ApiError {
    if (error instanceof Errors.ApiError) return error;
    const message = (error as { message?: string } | null)?.message;
    return new Errors.InternalServerError(message ?? fallbackMessage);
  }
}
