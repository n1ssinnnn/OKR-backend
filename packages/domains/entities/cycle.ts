export const CYCLE_STATUSES = ['planning', 'active', 'closed'] as const;

export const CYCLE_TYPES = ['quarterly', 'annual', 'custom'] as const;

export type CycleStatus = (typeof CYCLE_STATUSES)[number];

export type CycleType = (typeof CYCLE_TYPES)[number];

export type Cycle = {
  id: string;
  name: string;
  type: CycleType;
  startAt: string;
  endAt: string;
  status: CycleStatus;
  createdBy: string;
  createdAt: Date;
  updatedBy: string | null;
  updatedAt: Date;
  deletedBy: string | null;
  deletedAt: Date | null;
};

// Cycles in which objectives and key results can still be created or changed
export const OPEN_CYCLE_STATUSES: readonly CycleStatus[] = ['planning', 'active'];
