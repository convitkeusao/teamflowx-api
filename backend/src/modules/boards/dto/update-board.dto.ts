import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
export class UpdateBoardDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty({ message: 'Tên board không được để trống.' })
  @MaxLength(100, { message: 'Tên board không được vượt quá 100 ký tự.' })
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  columnsLocked?: boolean;
}
