import type { ObjectiveLevel } from '@entities/objective';

export type CreateObjectiveRequest = {
  cycleId: string;
  parentObjectiveId?: string;
  departmentId?: string;
  title: string;
  details?: string;
  level: ObjectiveLevel;
  ownerId?: string;
};
