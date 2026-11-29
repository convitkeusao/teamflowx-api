import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { ProjectDescriptionDto } from './project-description.dto.js';

export class UpdateProjectDto extends ProjectDescriptionDto {
  @ValidateIf((_project, value) => value !== undefined)
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty({ message: 'Tên project không được để trống.' })
  @MaxLength(100, { message: 'Tên project không được vượt quá 100 ký tự.' })
  name?: string;

  @ValidateIf((_project, value) => value !== undefined)
  @IsBoolean()
  requireTaskReview?: boolean;
}
