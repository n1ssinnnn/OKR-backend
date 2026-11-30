import type { ObjectiveLevel, ObjectiveStatus } from '@entities/objective';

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

// Only these fields can change; cycle, level and department are fixed once created.
export type UpdateObjectiveRequest = {
  title?: string;
  // null or blank clears it
  details?: string | null;
  ownerId?: string;
  // null removes the alignment
  parentObjectiveId?: string | null;
};

export type ObjectiveFilter = {
  cycleId?: string;
  level?: ObjectiveLevel;
  departmentId?: string;
  ownerId?: string;
  status?: ObjectiveStatus;
  parentObjectiveId?: string;
};
