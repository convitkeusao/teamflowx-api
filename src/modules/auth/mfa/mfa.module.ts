import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../../../prisma/prisma.module.js';
import { SessionModule } from '../sessions/session.module.js';
import { TotpModule } from '../totp/totp.module.js';
import { MfaController } from './mfa.controller.js';
import { MfaPendingGuard } from './mfa-pending.guard.js';
import { MfaPendingService } from './mfa-pending.service.js';
import { LoginFlowService } from './login-flow.service.js';
import { AuthHttpModule } from '../http/auth-http.module.js';

@Module({
  imports: [
    PrismaModule,
    SessionModule,
    TotpModule,
    ConfigModule,
    AuthHttpModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_MFA_SECRET'),
      }),
    }),
  ],
  controllers: [MfaController],
  providers: [MfaPendingService, MfaPendingGuard, LoginFlowService],
  exports: [MfaPendingService, LoginFlowService],
})
export class MfaModule {}
