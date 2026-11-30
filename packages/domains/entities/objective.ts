export const OBJECTIVE_LEVELS = [
  'company',
  'department',
  'individual',
] as const;

export const OBJECTIVE_STATUSES = [
  'draft',
  'active',
  'completed',
  'cancelled',
] as const;

export type ObjectiveLevel = (typeof OBJECTIVE_LEVELS)[number];

export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

export type Objective = {
  id: string;
  cycleId: string;
  parentObjectiveId: string | null;
  departmentId: string | null;
  title: string;
  details: string | null;
  level: ObjectiveLevel;
  status: ObjectiveStatus;
  progress: number;
  ownerId: string;
  createdBy: string;
  createdAt: Date;
  updatedBy: string | null;
  updatedAt: Date;
  deletedBy: string | null;
  deletedAt: Date | null;
};
