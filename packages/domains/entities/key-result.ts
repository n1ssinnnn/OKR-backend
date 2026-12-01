export const METRIC_TYPES = ['number', 'percentage', 'currency'] as const;

export type MetricType = (typeof METRIC_TYPES)[number];

export const KEY_RESULT_STATUSES = ['active', 'done', 'cancelled'] as const;

export type KeyResultStatus = (typeof KEY_RESULT_STATUSES)[number];

// Allowed status changes: forward only. done and cancelled are final.
export const KEY_RESULT_STATUS_TRANSITIONS: Record<KeyResultStatus, readonly KeyResultStatus[]> = {
  active: ['done', 'cancelled'],
  done: [],
  cancelled: [],
};

export const KEY_RESULT_HEALTHS = ['on_track', 'at_risk', 'off_track'] as const;

export type KeyResultHealth = (typeof KEY_RESULT_HEALTHS)[number];

export type KeyResult = {
  id: string;
  objectiveId: string;
  title: string;
  details: string | null;
  metricType: MetricType;
  unit: string | null;
  startValue: number;
  targetValue: number;
  currentValue: number;
  weight: number;
  // Derived: how far currentValue has moved from startValue toward targetValue, 0–100
  progress: number;
  status: KeyResultStatus;
  health: KeyResultHealth;
  ownerId: string;
  createdBy: string;
  createdAt: Date;
  updatedBy: string | null;
  updatedAt: Date;
  deletedBy: string | null;
  deletedAt: Date | null;
};

export type KeyResultCheckIn = {
  id: string;
  keyResultId: string;
  previousValue: number;
  value: number;
  confidence: number | null;
  note: string | null;
  createdBy: string;
  // Display name of the person who checked in
  authorName: string;
  createdAt: Date;
};
