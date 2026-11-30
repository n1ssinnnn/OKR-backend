export const OBJECTIVE_LEVELS = ['company', 'department', 'individual'] as const;

export const OBJECTIVE_STATUSES = ['draft', 'active', 'completed', 'cancelled'] as const;

// Statuses in which an objective can still be edited; completed and cancelled are final.
export const OPEN_OBJECTIVE_STATUSES = [
  'draft',
  'active',
] as const satisfies readonly (typeof OBJECTIVE_STATUSES)[number][];

// Allowed status changes: forward only. completed and cancelled are final.
export const OBJECTIVE_STATUS_TRANSITIONS: Record<
  (typeof OBJECTIVE_STATUSES)[number],
  readonly (typeof OBJECTIVE_STATUSES)[number][]
> = {
  draft: ['active', 'cancelled'],
  active: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export type ObjectiveLevel = (typeof OBJECTIVE_LEVELS)[number];

export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

export type Objective = {
  id: string;
  cycleId: string;
  parentObjectiveId: string | null;
  // True when the parent was deleted and the objective should be aligned to another one
  needsRealignment: boolean;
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
