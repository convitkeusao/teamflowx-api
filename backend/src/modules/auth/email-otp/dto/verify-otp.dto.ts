import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import { EMAIL_OTP_PATTERN } from '../email-otp.constants.js';

export class VerifyOtpDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value,)
  @IsEmail({}, { message: 'Email không hợp lệ.' })
  @MaxLength(254)
  email: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @Matches(EMAIL_OTP_PATTERN, { message: 'Mã OTP không hợp lệ.' })
  code: string;
}
