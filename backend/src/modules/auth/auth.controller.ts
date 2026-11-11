import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from './decorators/public.decorator.js';
import { RequireTrustedOrigin } from './http/decorators/require-trusted-origin.decorator.js';
import {
  AUTH_LOGIN_REQUEST_LIMIT,
  AUTH_LOGIN_VERIFY_OTP_REQUEST_LIMIT,
  AUTH_THROTTLE_TTL_MS,
} from './auth.constants.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { CookieService } from './http/cookie.service.js';
import { LoginDto } from './dto/login.dto.js';
import { VerifyOtpDto } from './email-otp/dto/verify-otp.dto.js';
import { SessionRefreshService } from './sessions/session-refresh.service.js';
import { SessionService } from './sessions/session.service.js';
import type { AuthenticatedUser } from './strategies/jwt.strategy.js';
import { MfaPendingService } from './mfa/mfa-pending.service.js';
import throttler from '@nestjs/throttler';

const { Throttle, ThrottlerGuard } = throttler;
@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);
  constructor(
    private readonly authService: AuthService,
    private readonly sessionRefresh: SessionRefreshService,
    private readonly sessions: SessionService,
    private readonly cookieService: CookieService,
    private readonly mfaPending: MfaPendingService,
  ) {}

  @Get('sessions')
  @Header('Cache-Control', 'no-store')
  async listSessions(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    return {
      sessions: await this.sessions.listActiveSessions(
        currentUser.id,
        currentUser.sid,
        userAgent,
      ),
    };
  }

  @Delete('sessions/:sessionId')
  @RequireTrustedOrigin('cookie')
  async revokeSession(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const currentSessionRevoked = await this.sessionRefresh.revokeSessionById(
      currentUser.id,
      sessionId,
      currentUser.sid,
    );
    if (currentSessionRevoked) this.cookieService.clearSession(res);
    return { currentSessionRevoked };
  }

  @Public()
  @Post('refresh')
  @RequireTrustedOrigin()
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = this.cookieService.getRefreshToken(req);
    if (!refreshToken) {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ.');
    }
    try {
      const tokens = await this.sessionRefresh.rotateRefreshToken(refreshToken, req.get('user-agent'));
      this.cookieService.setSession(
        res,
        tokens.accessToken,
        tokens.refreshToken,
      );
      return {
        accessToken: tokens.accessToken,
        user: tokens.user,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        this.cookieService.clearSession(res);
      }

      throw error;
    }
  }
  @Public()
  @Post('logout')
  @RequireTrustedOrigin()
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken = this.cookieService.getRefreshToken(req);
    if (refreshToken) {
      await this.sessionRefresh.revokeSession(refreshToken);
    }
    this.cookieService.clearSession(res);
    return { message: 'Đăng xuất thành công.' };
  }
  @Public()
  @Post('login')
  @RequireTrustedOrigin()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: AUTH_LOGIN_REQUEST_LIMIT } })
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(
      dto,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
    );
  }
  @Public()
  @Post('login/verify-otp')
  @RequireTrustedOrigin()
  @UseGuards(ThrottlerGuard)
  @Throttle({
    default: {
      limit: AUTH_LOGIN_VERIFY_OTP_REQUEST_LIMIT,
      ttl: AUTH_THROTTLE_TTL_MS,
      blockDuration: AUTH_THROTTLE_TTL_MS,
    },
  })
  async loginVerifyOtp(
    @Body() dto: VerifyOtpDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const startedAt = Date.now();
    try {
      const result = await this.authService.verifyLoginOtp(dto.email, dto.code, req.get('user-agent'));
      if (result.status === 'totp_required') {
        this.mfaPending.setCookie(res, result.pendingToken);
        return { status: 'totp_required', pendingToken: result.pendingToken };
      }
      this.cookieService.setSession(
        res,
        result.accessToken,
        result.refreshToken,
      );
      return { status: 'authenticated', user: result.user };
    } finally {
      this.logger.log(
        `Email OTP verification handled in ${Date.now() - startedAt}ms`,
      );
    }
  }
}
