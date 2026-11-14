import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CookieService } from './cookie.service.js';
import { TrustedOriginGuard } from './guards/trusted-origin.guard.js';

@Module({
  imports: [ConfigModule],
  providers: [CookieService, TrustedOriginGuard],
  exports: [CookieService, TrustedOriginGuard],
})
export class AuthHttpModule {}
