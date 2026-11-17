import { IsOptional, IsString, Matches } from 'class-validator';
import { EMAIL_OTP_PATTERN } from '../../auth/email-otp/email-otp.constants.js';

export class DeleteUserAccountDto {
  @IsString()
  @Matches(EMAIL_OTP_PATTERN)
  code: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/)
  totpCode?: string;
}
