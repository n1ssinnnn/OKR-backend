import type { CycleType } from '@entities/cycle';

export type CreateCycleRequest = {
  name: string;
  type?: CycleType;
  startAt: string;
  endAt: string;
};
