import { IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

export class SetTaskCoverDto {
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @MaxLength(80_000, { message: 'Ảnh bìa vượt quá dung lượng cho phép.' })
  @Matches(/^(?:aurora|ocean|sunset|data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2})$/, {
    message: 'Ảnh bìa không hợp lệ.',
  })
  cover: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(12_000)
  @Matches(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/)
  thumbnail?: string;
}
