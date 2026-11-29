import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ProjectDescriptionDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() || null : value)
  @IsOptional()
  @IsString()
  @MaxLength(1000, { message: 'Mô tả project không được vượt quá 1000 ký tự.' })
  description?: string | null;
}
