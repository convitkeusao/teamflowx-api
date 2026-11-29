import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
export class CreateColumnDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Tên column không được để trống.' })
  @MaxLength(100, { message: 'Tên column không được vượt quá 100 ký tự.' })
  name: string;
}
