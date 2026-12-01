import { t } from 'elysia';
import { QueryPagingValidator } from './common';
import {
  KEY_RESULT_HEALTHS,
  KEY_RESULT_STATUSES,
  METRIC_TYPES,
} from '../../../packages/domains/entities/key-result';

const requiredText = t.String({ minLength: 1, pattern: '\\S' }); // not empty or whitespace only

// Bounds of the numeric(14, 4) columns
const value = t.Number({ minimum: -9999999999, maximum: 9999999999 });
// Percentage of the objective's score (numeric(5, 2) column)
const weight = t.Number({ exclusiveMinimum: 0, maximum: 100 });

export const keyResultIdParams = t.Object({ id: t.String() });

export const createKeyResultRequest = t.Object({
  objectiveId: requiredText,
  title: requiredText,
  details: t.Optional(t.String()),
  metricType: t.Optional(t.UnionEnum(METRIC_TYPES)),
  unit: t.Optional(t.String()),
  // Defaults to 0
  startValue: t.Optional(value),
  targetValue: value,
  // Percentage; the objective's weights must total 100 to activate it
  weight,
  // Defaults to the objective's owner
  ownerId: t.Optional(t.String()),
});

// Full replacement of the editable fields: every field must be sent
export const updateKeyResultRequest = t.Object({
  title: requiredText,
  // null or blank clears it
  details: t.Nullable(t.String()),
  metricType: t.UnionEnum(METRIC_TYPES),
  // null or blank clears it
  unit: t.Nullable(t.String()),
  startValue: value,
  targetValue: value,
  weight,
  ownerId: requiredText,
});

// Every key result of the objective that is not cancelled, exactly once, totalling 100
export const reallocateWeightsRequest = t.Object({
  objectiveId: requiredText,
  weights: t.Array(t.Object({ keyResultId: requiredText, weight }), { minItems: 1 }),
});

export const changeKeyResultStatusRequest = t.Object({
  status: t.UnionEnum(KEY_RESULT_STATUSES),
});

// Check-ins are always sorted by creation time, so there is no orderBy
export const listCheckInsQuery = t.Omit(QueryPagingValidator, ['orderBy']);

export const createCheckInRequest = t.Object({
  value,
  // How likely the target will be hit, 1–10
  confidence: t.Optional(t.Integer({ minimum: 1, maximum: 10 })),
  note: t.Optional(t.String({ maxLength: 2000 })),
  // Leave out to keep the key result's current health
  health: t.Optional(t.UnionEnum(KEY_RESULT_HEALTHS)),
});
