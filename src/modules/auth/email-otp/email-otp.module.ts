import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EmailOtpService } from './email-otp.service.js';
import { PrismaModule } from '../../../prisma/prisma.module.js';
import { CryptoModule } from '../../../common/crypto/crypto.module.js';

import { EmailOtpIssuerService } from './email-otp-issuer.service.js';

@Module({
  imports: [ConfigModule, PrismaModule, CryptoModule],
  providers: [EmailOtpService, EmailOtpIssuerService],
  exports: [EmailOtpService, EmailOtpIssuerService],
})
export class EmailOtpModule {}
