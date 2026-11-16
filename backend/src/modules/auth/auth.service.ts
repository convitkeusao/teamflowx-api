import { Injectable } from '@nestjs/common';
import { LoginDto } from './dto/login.dto.js';
import { EmailOtpService } from './email-otp/email-otp.service.js';
import { LoginFlowService } from './mfa/login-flow.service.js';
import { EmailOtpIssuerService } from './email-otp/email-otp-issuer.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly emailOtp: EmailOtpService,
    private readonly emailOtpIssuer: EmailOtpIssuerService,
    private readonly loginFlow: LoginFlowService,
  ) {}

  async login(dto: LoginDto, ip: string) {
    return this.emailOtpIssuer.requestAuthOtp(dto.email, ip);
  }

  async verifyLoginOtp(email: string, code: string, userAgent?: string) {
    return this.emailOtp.verifyAuthOtp(email, code, (userId, tx) =>
      this.loginFlow.complete(userId, tx, userAgent),
    );
  }
}
