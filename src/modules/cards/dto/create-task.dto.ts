import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { TaskPriority } from '../../../generated/prisma/client.js';
export class CreateTaskDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsUUID('4')
  clientRequestId?: string;

  @IsUUID('4')
  columnId: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề task không được để trống.' })
  @MaxLength(200, {
    message: 'Tiêu đề task không được vượt quá 200 ký tự.',
  })
  title: string;
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(TaskPriority)
  priority?: TaskPriority;
  @IsOptional()
  @IsUUID('4')
  assigneeId?: string | null;
  @IsOptional()
  @IsDateString()
  dueDate?: string | null;
}
