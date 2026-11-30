import type { MetricType } from '@entities/key-result';

export type CreateKeyResultRequest = {
  objectiveId: string;
  title: string;
  details?: string;
  metricType?: MetricType;
  unit?: string;
  startValue?: number;
  targetValue: number;
  weight?: number;
  ownerId?: string;
};

export type CreateCheckInRequest = {
  keyResultId: string;
  value: number;
  confidence?: number; // Confidence level is 1 to 10
  note?: string;
};
