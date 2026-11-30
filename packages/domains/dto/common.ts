import type { UserRole } from '@entities/user';

export type Actor = {
  id: string;
  role: UserRole;
  departmentId: string;
};
