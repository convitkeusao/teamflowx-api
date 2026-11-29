import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
export class CreateChecklistItemDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Nội dung checklist không được để trống.' })
  @MaxLength(500, {
    message: 'Nội dung checklist không được vượt quá 500 ký tự.',
  })
  content: string;
}
