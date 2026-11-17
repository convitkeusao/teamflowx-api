import type { ProjectRole } from '../../common/types/api-contracts.js';

export function canWriteProject(role: ProjectRole) {
  return role !== 'VIEWER';
}

export function canManageProject(role: ProjectRole) {
  return role === 'OWNER';
}
