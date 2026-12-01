import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaginationDto } from '../../../common/http/pagination.js';
import { ActivityAction } from '../../../generated/prisma/client.js';
export class ListActivitiesDto extends PaginationDto {
  @IsOptional()
  @IsEnum(ActivityAction)
  action?: ActivityAction;
  @IsOptional()
  @IsUUID('4')
  actorId?: string;
  @IsOptional()
  @IsUUID('4')
  taskId?: string;
}
