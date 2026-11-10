import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PrismaModule } from '../../../prisma/prisma.module.js';
import { SessionService } from './session.service.js';
import { SessionRefreshService } from './session-refresh.service.js';
import { SessionTokenService } from './session-token.service.js';
import { ACCESS_TOKEN_TTL } from './session.constants.js';

@Module({
  imports: [
    PrismaModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          expiresIn: ACCESS_TOKEN_TTL,
        },
      }),
    }),
  ],
  providers: [SessionService, SessionRefreshService, SessionTokenService],
  exports: [SessionService, SessionRefreshService],
})
export class SessionModule {}
