import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { CookieService } from '../cookie.service.js';

export const TrustedOriginMode = Reflector.createDecorator<
  'always' | 'cookie'
>();

@Injectable()
export class TrustedOriginGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly cookies: CookieService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const mode = this.reflector.getAllAndOverride(TrustedOriginMode, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<Request>();
    if (mode !== 'cookie' || this.cookies.getAccessToken(request)) {
      this.cookies.assertTrustedOrigin(request);
    }
    return true;
  }
}
