import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
export class UpdateChecklistItemDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Nội dung checklist không được để trống.' })
  @MaxLength(500, {
    message: 'Nội dung checklist không được vượt quá 500 ký tự.',
  })
  content?: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isCompleted?: boolean;
}
