import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { RequireTrustedOrigin } from '../auth/http/decorators/require-trusted-origin.decorator.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import throttler from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CookieService } from '../auth/http/cookie.service.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import { DeleteUserAccountDto } from './dto/delete-user-account.dto.js';
import { UsersService } from './users.service.js';
import { AUTH_VERIFY_OTP_REQUEST_LIMIT } from '../auth/auth.constants.js';

const { Throttle, ThrottlerGuard } = throttler;

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly cookies: CookieService,
  ) {}
  @Get('me')
  async getMyProfile(@CurrentUser() currentUser: AuthenticatedUser) {
    return { user: await this.usersService.getProfile(currentUser.id) };
  }
  @Post('me/deletion-otp')
  @RequireTrustedOrigin('cookie')
  @UseGuards(ThrottlerGuard)
  requestDeletionOtp(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.usersService.requestDeletionOtp(
      currentUser,
      req.ip ?? req.socket.remoteAddress ?? 'unknown',
    );
  }

  @Delete('me')
  @RequireTrustedOrigin('cookie')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: AUTH_VERIFY_OTP_REQUEST_LIMIT } })
  async deleteMyAccount(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: DeleteUserAccountDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.usersService.deleteAccount(currentUser, dto);
    this.cookies.clearSession(res);
    return result;
  }
}
