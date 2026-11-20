import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { ActivityAction } from '../../../generated/prisma/client.js';
export class ListActivitiesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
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
