import { MFA_COOKIE, MFA_COOKIE_PATH, MFA_TTL_MS } from './mfa.constants.js';
import { apiCookiePath, isProxiedApiResponse } from '../../../config/api-proxy.js';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../../generated/prisma/client.js';

export interface MfaChallenge {
  userId: string;
  id: string;
  expiresAt: number;
}

@Injectable()
export class MfaPendingService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async issue(userId: string, tx: Prisma.TransactionClient): Promise<string> {
    const id = randomUUID();
    await tx.userSecurity.update({
      where: { userId },
      data: { mfaPendingId: id },
    });
    return this.jwt.signAsync(
      { sub: userId, typ: 'mfa_pending' },
      {
        secret: this.config.getOrThrow('JWT_MFA_SECRET'),
        expiresIn: MFA_TTL_MS / 1000,
        jwtid: id,
      },
    );
  }

  async verify(token: string | undefined): Promise<MfaChallenge> {
    if (!token) throw new UnauthorizedException('Phiên xác thực đã hết hạn.');
    try {
      const p = await this.jwt.verifyAsync<{
        sub: string;
        typ: string;
        jti: string;
        exp: number;
      }>(token, {
        secret: this.config.getOrThrow('JWT_MFA_SECRET'),
      });
      if (
        p.typ !== 'mfa_pending' ||
        !p.sub ||
        !p.jti ||
        !Number.isFinite(p.exp)
      ) {
        throw new Error('Invalid MFA challenge');
      }
      return { userId: p.sub, id: p.jti, expiresAt: p.exp * 1000 };
    } catch {
      throw new UnauthorizedException('Phiên xác thực đã hết hạn.');
    }
  }

  setCookie(res: Response, token: string) {
    const isProduction = this.config.get('NODE_ENV') === 'production';
    res.cookie(MFA_COOKIE, token, {
      httpOnly: true,
      sameSite: isProduction && !isProxiedApiResponse(res) ? 'none' : 'lax',
      secure: isProduction,
      maxAge: MFA_TTL_MS,
      path: apiCookiePath(res, MFA_COOKIE_PATH),
    });
  }

  clearCookie(res: Response) {
    const isProduction = this.config.get('NODE_ENV') === 'production';
    res.clearCookie(MFA_COOKIE, {
      httpOnly: true,
      sameSite: isProduction && !isProxiedApiResponse(res) ? 'none' : 'lax',
      secure: isProduction,
      path: apiCookiePath(res, MFA_COOKIE_PATH),
    });
  }
}
