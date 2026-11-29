import { CurrentUser } from '../../../common/decorators/current-user.decorator.js';
import { RequireTrustedOrigin } from '../http/decorators/require-trusted-origin.decorator.js';
import { Body, Controller, Post } from '@nestjs/common';
import type { AuthenticatedUser } from '../strategies/jwt.strategy.js';
import { TotpService } from './totp.service.js';
import { TotpCodeDto } from './dto/totp-code.dto.js';
import { DisableTotpDto } from './dto/disable-totp.dto.js';
import { TotpEnrollmentService } from './totp-enrollment.service.js';

@Controller('auth/totp')
@RequireTrustedOrigin()
export class TotpController {
  constructor(
    private readonly totpService: TotpService,
    private readonly enrollment: TotpEnrollmentService,
  ) {}
  @Post('setup')
  setup(@CurrentUser() currentUser: AuthenticatedUser) {
    return this.enrollment.setup(currentUser.id);
  }
  @Post('enable')
  enable(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: TotpCodeDto,
  ) {
    return this.enrollment.enable(currentUser.id, dto.code, currentUser.sid);
  }
  @Post('disable')
  disable(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: DisableTotpDto,
  ) {
    return this.totpService.disable(currentUser.id, currentUser.sid, dto.code);
  }
}
