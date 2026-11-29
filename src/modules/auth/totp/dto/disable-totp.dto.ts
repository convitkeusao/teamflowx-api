import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class DisableTotpDto {
  @IsString()
  @IsNotEmpty({ message: 'Mã xác thực không được để trống.' })
  @MaxLength(32, { message: 'Mã xác thực không hợp lệ.' })
  code: string;
}
