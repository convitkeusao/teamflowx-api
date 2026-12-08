import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { TaskPriority } from '../../../generated/prisma/client.js';
import { PageNumberDto } from '../../../common/http/pagination.js';

export class ListBoardTasksDto extends PageNumberDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  search?: string;
  @IsOptional()
  @IsUUID('4')
  assigneeId?: string;
  @IsOptional()
  @IsEnum(TaskPriority)
  priority?: TaskPriority;
  @IsOptional()
  @IsUUID('4')
  labelId?: string;
  @IsOptional()
  @IsUUID('4')
  columnId?: string;
  @IsOptional()
  @IsDateString()
  dueDateFrom?: string;
  @IsOptional()
  @IsDateString()
  dueDateTo?: string;
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  })
  @IsBoolean()
  overdue?: boolean;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(250)
  limit = 20;
}
