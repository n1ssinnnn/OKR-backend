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

// Weights are percentages: the KRs of an objective that are not cancelled should total 100.
// Summed in hundredths (the column keeps 2 decimals) so 33.33 + 33.33 + 33.34 is exactly 100.
export const weightTotal = (krs: Pick<KeyResult, 'weight' | 'status'>[]): number =>
  krs
    .filter((kr) => kr.status !== 'cancelled')
    .reduce((cents, kr) => cents + Math.round(kr.weight * 100), 0) / 100;

export type WeightAllocation = { keyResultId: string; weight: number };

// Checks a full re-allocation of an objective's weights: every KR that is not cancelled
// listed exactly once, nothing else, totalling 100. Returns the problem, or null when valid.
export const weightAllocationError = (
  current: Pick<KeyResult, 'id' | 'status'>[],
  requested: WeightAllocation[],
): string | null => {
  const counted = new Set(current.filter((kr) => kr.status !== 'cancelled').map((kr) => kr.id));
  const seen = new Set<string>();

  const duplicates = requested.filter((r) => seen.size === seen.add(r.keyResultId).size);
  if (duplicates.length) {
    return `Key result listed more than once: ${[...new Set(duplicates.map((r) => r.keyResultId))].join(', ')}`;
  }
  const unknown = requested.filter((r) => !counted.has(r.keyResultId));
  if (unknown.length) {
    return `Not an active or done key result of this objective: ${unknown.map((r) => r.keyResultId).join(', ')}`;
  }
  const missing = [...counted].filter((id) => !seen.has(id));
  if (missing.length) {
    return `Missing weight for key result(s): ${missing.join(', ')}`;
  }
  const total = weightTotal(requested.map((r) => ({ weight: r.weight, status: 'active' })));
  if (total !== 100) {
    return `Weights must total 100; they total ${total}`;
  }
  return null;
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
