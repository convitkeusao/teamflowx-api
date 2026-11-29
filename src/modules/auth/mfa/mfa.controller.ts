import { Public } from '../decorators/public.decorator.js';
import { RequireTrustedOrigin } from '../http/decorators/require-trusted-origin.decorator.js';
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { TotpCodeDto } from '../totp/dto/totp-code.dto.js';
import { MfaPendingGuard } from './mfa-pending.guard.js';
import { CurrentMfaChallenge } from './mfa-challenge.decorator.js';
import { MfaPendingService, type MfaChallenge } from './mfa-pending.service.js';
import { LoginFlowService } from './login-flow.service.js';
import { CookieService } from '../http/cookie.service.js';

@Controller('auth/mfa')
export class MfaController {
  constructor(
    private readonly loginFlow: LoginFlowService,
    private readonly mfaPending: MfaPendingService,
    private readonly cookieService: CookieService,
  ) {}

  @Public()
  @Post('verify')
  @RequireTrustedOrigin()
  @HttpCode(200)
  @UseGuards(MfaPendingGuard)
  async verify(
    @CurrentMfaChallenge() challenge: MfaChallenge,
    @Body() dto: TotpCodeDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const outcome = await this.loginFlow.verifyMfa(challenge, dto.code, userAgent);
    // Set cookie session đúng như chỗ login/verify cũ đang làm (xem Bước 7)
    this.cookieService.setSession(
      res,
      outcome.accessToken,
      outcome.refreshToken,
    );
    this.mfaPending.clearCookie(res);
    return { status: 'authenticated', user: outcome.user };
  }
}
