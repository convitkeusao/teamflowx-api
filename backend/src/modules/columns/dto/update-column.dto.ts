import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { ColumnStatus } from '../../../generated/prisma/client.js';
export class UpdateColumnDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty({ message: 'Tên column không được để trống.' })
  @MaxLength(100, { message: 'Tên column không được vượt quá 100 ký tự.' })
  name?: string;

  @IsOptional()
  @IsEnum(ColumnStatus)
  status?: ColumnStatus | null;
}
