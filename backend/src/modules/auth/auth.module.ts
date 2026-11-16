import {
  AUTH_LOGIN_REQUEST_LIMIT,
  AUTH_THROTTLE_TTL_MS,
} from './auth.constants.js';
// Quản lý các thành phần xác thực
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import throttler from '@nestjs/throttler';
import { EmailOtpModule } from './email-otp/email-otp.module.js';
import { AuthHttpModule } from './http/auth-http.module.js';
import { SessionModule } from './sessions/session.module.js';
import { TotpModule } from './totp/totp.module.js';
import { OAuthController } from './oauth/oauth.controller.js';
import { OAuthService } from './oauth/oauth.service.js';
import { OAuthProviderService } from './oauth/oauth-provider.service.js';
import { OAuthIdentityService } from './oauth/oauth-identity.service.js';
import { MfaModule } from './mfa/mfa.module.js';

@Module({
  imports: [
    ConfigModule,
    AuthHttpModule,
    throttler.ThrottlerModule.forRoot({
      throttlers: [
        { limit: AUTH_LOGIN_REQUEST_LIMIT, ttl: AUTH_THROTTLE_TTL_MS },
      ],
      errorMessage: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.',
    }),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      }),
    }),
    EmailOtpModule,
    SessionModule,
    TotpModule,
    MfaModule,
    PassportModule.register({
      session: false,
    }),
  ],

  controllers: [AuthController, OAuthController],

  providers: [
    AuthService,
    JwtStrategy,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    OAuthService,
    OAuthProviderService,
    OAuthIdentityService,
  ],
  exports: [
    JwtStrategy,
    AuthHttpModule,
    throttler.ThrottlerModule,
  ],
})
export class AuthModule {}
