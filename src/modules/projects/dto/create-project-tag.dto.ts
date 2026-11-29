import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';

export class CreateProjectTagDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().normalize('NFC') : value)
  @IsString()
  @Length(1, 40)
  name: string;

  @IsString()
  @Matches(/^#[0-9a-f]{6}$/i)
  color: string;
}
