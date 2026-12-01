import type { Tx } from '../db';
import type { KeyResult } from '../domains/entities/key-result';
import type { KeyResultRepository } from '../repositories/key-result-repo';
import type { ObjectiveRepository } from '../repositories/objective-repo';

const round2 = (value: number) => Math.round(value * 100) / 100;

// Round like Postgres numeric does (half away from zero), so the service compares and
// stores exactly what the column keeps and a CHECK constraint never fails behind its back.
const roundHalfAwayFromZero = (value: number, decimals: number) => {
  const factor = 10 ** decimals;
  return (Math.sign(value) * Math.round(Math.abs(value) * factor)) / factor;
};

// start/target/current/check-in values: numeric(14, 4)
export const toStoredValue = (value: number): number => roundHalfAwayFromZero(value, 4);

// weight: numeric(5, 2)
export const toStoredWeight = (value: number): number => roundHalfAwayFromZero(value, 2);

// How far a key result has moved from its start value toward its target, 0–100.
// Works for decreasing targets (target < start) too. Values past the target or
// behind the start are clamped.
export const keyResultProgress = (
  kr: Pick<KeyResult, 'startValue' | 'targetValue' | 'currentValue'>,
): number => {
  const ratio = (kr.currentValue - kr.startValue) / (kr.targetValue - kr.startValue);
  return round2(Math.min(100, Math.max(0, ratio * 100)));
};

// Weighted average of the objective's key results, ignoring cancelled ones.
// 0 when nothing is left to average.
export const objectiveProgress = (
  krs: Pick<KeyResult, 'startValue' | 'targetValue' | 'currentValue' | 'weight' | 'status'>[],
): number => {
  const counted = krs.filter((kr) => kr.status !== 'cancelled');
  const totalWeight = counted.reduce((sum, kr) => sum + kr.weight, 0);
  if (totalWeight === 0) return 0;

  const weighted = counted.reduce((sum, kr) => sum + keyResultProgress(kr) * kr.weight, 0);
  return round2(weighted / totalWeight);
};

// Recompute and store the objective's progress from its key results. Call it inside the
// transaction that changed a key result, after locking the objective row.
export const recalculateObjectiveProgress = async (
  objectiveId: string,
  keyResultRepo: KeyResultRepository,
  objectiveRepo: ObjectiveRepository,
  tx: Tx,
): Promise<number> => {
  const keyResults = await keyResultRepo.findByObjectiveId(objectiveId, tx);
  const progress = objectiveProgress(keyResults);
  await objectiveRepo.updateProgress(objectiveId, progress, tx);
  return progress;
};
