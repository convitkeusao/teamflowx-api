import { MFA_COOKIE } from './mfa.constants.js';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { MfaPendingService } from './mfa-pending.service.js';
import type { MfaChallengeRequest } from './mfa-challenge.decorator.js';

@Injectable()
export class MfaPendingGuard implements CanActivate {
  constructor(private readonly mfa: MfaPendingService) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<MfaChallengeRequest>();
    req.mfaChallenge = await this.mfa.verify(req.cookies?.[MFA_COOKIE]);
    return true;
  }
}
