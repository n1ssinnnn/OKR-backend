import type {
  KeyResult,
  KeyResultCheckIn,
  KeyResultHealth,
  MetricType,
} from '@entities/key-result';

export type CreateKeyResultRequest = {
  objectiveId: string;
  title: string;
  details?: string;
  metricType?: MetricType;
  unit?: string;
  // Defaults to 0; currentValue starts here
  startValue?: number;
  targetValue: number;
  // Percentage of the objective's score; the objective's weights must total 100 to activate it
  weight: number;
  // Defaults to the objective's owner
  ownerId?: string;
};

// PUT body: every editable field, sent in full. The objective is fixed once created.
export type UpdateKeyResultRequest = {
  title: string;
  // null or blank clears it
  details: string | null;
  metricType: MetricType;
  // null or blank clears it
  unit: string | null;
  // Can only change while the key result has no check-ins
  startValue: number;
  targetValue: number;
  weight: number;
  ownerId: string;
};

export type CreateCheckInRequest = {
  value: number;
  confidence?: number; // Confidence level is 1 to 10
  note?: string;
  // Leave out to keep the key result's current health
  health?: KeyResultHealth;
};

export type CheckInResult = {
  checkIn: KeyResultCheckIn;
  keyResult: KeyResult;
  objectiveProgress: number;
};

// PUT /key-result/weights: every key result of the objective that is not cancelled,
// with new weights totalling 100
export type ReallocateWeightsRequest = {
  objectiveId: string;
  weights: { keyResultId: string; weight: number }[];
};

export type ReallocateWeightsResult = {
  objectiveId: string;
  keyResults: KeyResult[];
  objectiveProgress: number;
};

export type DeleteKeyResultResult = {
  id: string;
  objectiveProgress: number;
};
