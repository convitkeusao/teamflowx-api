import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TaskPriority } from '../../../generated/prisma/client.js';
export class UpdateTaskDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề task không được để trống.' })
  @MaxLength(200, {
    message: 'Tiêu đề task không được vượt quá 200 ký tự.',
  })
  title?: string;
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;
  @IsOptional()
  @IsString()
  @MaxLength(300)
  githubPullRequestUrl?: string | null;
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(TaskPriority)
  priority?: TaskPriority;
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isCompleted?: boolean;
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['approve', 'request_changes'])
  reviewAction?: 'approve' | 'request_changes';
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isBlocked?: boolean;
  @IsOptional()
  @IsUUID('4')
  assigneeId?: string | null;
  @IsOptional()
  @IsDateString({ strict: true })
  dueDate?: string | null;
}
