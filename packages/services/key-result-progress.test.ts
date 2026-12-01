import { describe, expect, test } from 'bun:test';
import type { KeyResultStatus } from '../domains/entities/key-result';
import {
  keyResultProgress,
  objectiveProgress,
  toStoredValue,
  toStoredWeight,
} from './key-result-progress';

describe('keyResultProgress', () => {
  const kr = (startValue: number, targetValue: number, currentValue: number) => ({
    startValue,
    targetValue,
    currentValue,
  });

  test('increasing target', () => expect(keyResultProgress(kr(0, 200, 50))).toBe(25));
  test('decreasing target', () => expect(keyResultProgress(kr(50, 10, 30))).toBe(50));
  test('past target clamps to 100', () => expect(keyResultProgress(kr(0, 100, 150))).toBe(100));
  test('behind start clamps to 0', () => expect(keyResultProgress(kr(50, 10, 60))).toBe(0));
  test('rounds to 2 decimals', () => expect(keyResultProgress(kr(0, 3, 1))).toBe(33.33));
});

describe('objectiveProgress', () => {
  const w = (currentValue: number, weight: number, status: KeyResultStatus = 'active') => ({
    startValue: 0,
    targetValue: 100,
    currentValue,
    weight,
    status,
  });

  test('weighted average', () => expect(objectiveProgress([w(100, 1), w(0, 3)])).toBe(25));
  test('cancelled KRs excluded', () =>
    expect(objectiveProgress([w(80, 1), w(0, 5, 'cancelled')])).toBe(80));
  test('done KRs count at their real progress', () =>
    expect(objectiveProgress([w(60, 1, 'done')])).toBe(60));
  test('no KRs → 0', () => expect(objectiveProgress([])).toBe(0));
  test('only cancelled → 0', () => expect(objectiveProgress([w(90, 1, 'cancelled')])).toBe(0));
});

describe('storage rounding', () => {
  test('values round to the 4 decimals numeric(14,4) keeps', () => {
    expect(toStoredValue(1.00001)).toBe(1);
    expect(toStoredValue(0.00005)).toBe(0.0001);
    expect(toStoredValue(-2.34567)).toBe(-2.3457);
  });
  test('weights round to the 2 decimals numeric(5,2) keeps', () => {
    expect(toStoredWeight(0.001)).toBe(0);
    expect(toStoredWeight(1.239)).toBe(1.24);
  });
});
