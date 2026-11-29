import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
export class UpdateBoardLabelDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Tên label không được để trống.' })
  @MaxLength(50, { message: 'Tên label không được vượt quá 50 ký tự.' })
  name?: string;
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'Màu label phải ở định dạng hex #RRGGBB.',
  })
  color?: string;
}
