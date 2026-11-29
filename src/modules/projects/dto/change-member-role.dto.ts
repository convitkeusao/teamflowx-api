import { IsIn } from 'class-validator';
import { GroupRole } from '../../../generated/prisma/client.js';
import type { ProjectRole } from '../../../common/types/api-contracts.js';

export class ChangeMemberRoleDto {
  @IsIn([GroupRole.MEMBER, GroupRole.VIEWER], {
    message: 'Role chỉ có thể là MEMBER hoặc VIEWER.',
  })
  role: Exclude<ProjectRole, 'OWNER'>;
}
