import { ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../auth.constants.js';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, timingSafeEqual } from 'crypto';
import type { Request, Response } from 'express';
import { resolveFrontendUrl } from '../../../config/frontend-url.js';
import {
  ACCESS_TOKEN_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
} from '../sessions/session.constants.js';

import type { OAuthProvider } from '../oauth/oauth.types.js';

@Injectable()
export class CookieService {
  constructor(private readonly configService: ConfigService) {}

  setSession(res: Response, accessToken: string, refreshToken: string) {
    this.setAccessCookie(res, accessToken);
    this.setRefreshCookie(res, refreshToken);
  }

  clearSession(res: Response) {
    this.clearRefreshCookie(res);
    this.clearAccessCookie(res);
  }

  getRefreshToken(req: Request): string | null {
    const cookie = req.cookies?.[REFRESH_COOKIE_NAME];
    return typeof cookie === 'string' ? cookie : null;
  }

  createOAuthState(): string {
    return randomBytes(32).toString('base64url');
  }

  setOAuthState(
    res: Response,
    provider: OAuthProvider,
    state: string,
    sessionId?: string,
  ) {
    res.cookie(
      this.getOAuthStateCookieName(provider),
      sessionId ? `${state}.${sessionId}` : state,
      {
        httpOnly: true,
        secure: this.isProduction(),
        sameSite: 'lax',
        maxAge: 10 * 60 * 1000,
        path: '/auth/oauth',
      },
    );
  }

  consumeOAuthState(
    req: Request,
    res: Response,
    provider: OAuthProvider,
    state: string | undefined,
  ): { sessionId?: string } | null {
    const cookieName = this.getOAuthStateCookieName(provider);
    const cookieState = req.cookies?.[cookieName];
    res.clearCookie(cookieName, {
      httpOnly: true,
      secure: this.isProduction(),
      sameSite: 'lax',
      path: '/auth/oauth',
    });
    if (typeof cookieState !== 'string' || typeof state !== 'string')
      return null;
    const [expectedState, sessionId] = cookieState.split('.');
    const left = Buffer.from(expectedState);
    const right = Buffer.from(state);
    return left.length === right.length && timingSafeEqual(left, right)
      ? { sessionId }
      : null;
  }

  getAccessToken(req: Request): string | undefined {
    const cookie = req.cookies?.[ACCESS_COOKIE_NAME];
    return typeof cookie === 'string' ? cookie : undefined;
  }

  getFrontendBaseUrl(): string {
    return resolveFrontendUrl(this.configService);
  }

  assertTrustedOrigin(req: Request) {
    const requestOrigin = req.get('origin');
    const configuredOrigins = (
      this.configService.get<string>('FRONTEND_URL') ?? ''
    )
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
      .flatMap((value) => {
        try {
          return [new URL(value).origin];
        } catch {
          return [];
        }
      });

    if (!requestOrigin || !configuredOrigins.includes(requestOrigin)) {
      throw new ForbiddenException('Origin không được phép.');
    }
  }

  private isProduction(): boolean {
    return this.configService.get('NODE_ENV') === 'production';
  }

  private getOAuthStateCookieName(provider: OAuthProvider): string {
    return `oauth_state_${provider}`;
  }

  private getRefreshCookieOptions() {
    return {
      httpOnly: true,
      secure: this.isProduction(),
      sameSite: this.isProduction() ? ('none' as const) : ('lax' as const),
      path: '/auth',
    };
  }

  private setRefreshCookie(res: Response, refreshToken: string) {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...this.getRefreshCookieOptions(),
      maxAge: REFRESH_TOKEN_TTL_MS,
    });
  }

  private clearRefreshCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE_NAME, this.getRefreshCookieOptions());
  }

  private clearAccessCookie(res: Response) {
    res.clearCookie(ACCESS_COOKIE_NAME, {
      httpOnly: true,
      secure: this.isProduction(),
      sameSite: this.isProduction() ? 'none' : 'lax',
      path: '/',
    });
  }

  private setAccessCookie(res: Response, accessToken: string) {
    res.cookie(ACCESS_COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure: this.isProduction(),
      sameSite: this.isProduction() ? 'none' : 'lax',
      path: '/',
      maxAge: ACCESS_TOKEN_TTL_MS,
    });
  }
}
