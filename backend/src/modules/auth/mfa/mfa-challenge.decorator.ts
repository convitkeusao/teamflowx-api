import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { MfaChallenge } from './mfa-pending.service.js';

export type MfaChallengeRequest = Request & { mfaChallenge: MfaChallenge };

export const CurrentMfaChallenge = createParamDecorator(
  (_data: unknown, context: ExecutionContext): MfaChallenge =>
    context.switchToHttp().getRequest<MfaChallengeRequest>().mfaChallenge,
);
