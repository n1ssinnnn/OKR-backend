import type { KeyResult } from '@entities/key-result';
import type { Objective, ObjectiveLevel, ObjectiveStatus } from '@entities/objective';

export type CreateObjectiveRequest = {
  cycleId: string;
  parentObjectiveId?: string;
  // Required for department level; derived from the owner for individual; not allowed for company.
  departmentId?: string;
  title: string;
  details?: string;
  level: ObjectiveLevel;
  // Defaults to the signed-in user.
  ownerId?: string;
};

// PUT body: every editable field, sent in full. Cycle, level and department are fixed
// once created.
export type UpdateObjectiveRequest = {
  title: string;
  // null or blank clears it
  details: string | null;
  ownerId: string;
  // null removes the alignment
  parentObjectiveId: string | null;
};

export type ObjectiveFilter = {
  cycleId?: string;
  level?: ObjectiveLevel;
  departmentId?: string;
  ownerId?: string;
  status?: ObjectiveStatus;
  parentObjectiveId?: string;
  needsRealignment?: boolean;
};

// A child objective that lost its parent when the parent was deleted
export type UnlinkedChildObjective = Pick<Objective, 'id' | 'title' | 'level' | 'ownerId'>;

export type DeleteObjectiveResult = {
  id: string;
  // Children whose alignment was removed; open ones are flagged with needsRealignment
  unlinkedChildren: UnlinkedChildObjective[];
  deletedKeyResults: number;
};

// GET /objective/:id: the objective with its key results (not deleted, oldest first)
export type ObjectiveDetail = Objective & {
  keyResults: KeyResult[];
  // Sum of the weights (%) of key results that are not cancelled
  totalWeight: number;
  // totalWeight is exactly 100; required before the objective can be activated
  weightsBalanced: boolean;
};
