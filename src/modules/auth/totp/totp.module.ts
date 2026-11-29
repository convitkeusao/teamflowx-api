import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module.js';
import { CryptoModule } from '../../../common/crypto/crypto.module.js';
import { TotpController } from './totp.controller.js';
import { TotpService } from './totp.service.js';
import { TotpAttemptsService } from './totp-attempts.service.js';
import { AuthHttpModule } from '../http/auth-http.module.js';

import { TotpEnrollmentService } from './totp-enrollment.service.js';

@Module({
  imports: [PrismaModule, CryptoModule, AuthHttpModule],
  controllers: [TotpController],
  providers: [
    TotpService,
    TotpEnrollmentService,
    TotpAttemptsService,
  ],
  exports: [TotpService, TotpAttemptsService],
})
export class TotpModule {}
