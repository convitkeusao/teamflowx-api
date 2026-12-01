import { ACCESS_COOKIE_NAME } from '../auth.constants.js';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { measurePerformance } from '../../../common/http/request-performance.js';

interface AccessTokenPayload {
  sub: string;
  sid: string;
  exp?: number;
}

export interface AuthenticatedUser {
  id: string;
  sid: string;
  email: string | null;
  fullName: string | null;
  avatarUrl: string | null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        (request: Request) => request.cookies?.[ACCESS_COOKIE_NAME] ?? null,
      ]),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: AccessTokenPayload): Promise<AuthenticatedUser> {
    if (!payload.sub || !payload.sid) {
      throw new UnauthorizedException('Access token không hợp lệ.');
    }

    const session = await measurePerformance('session', () => this.prisma.authSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            avatarUrl: true,
          },
        },
      },
    }));

    if (!session) {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ.');
    }

    return {
      ...session.user,
      sid: payload.sid,
    };
  }

  async validateAccessToken(
    token: string,
  ): Promise<AuthenticatedUser & { expiresAt: number }> {
    try {
      const payload =
        await this.jwtService.verifyAsync<AccessTokenPayload>(token);
      if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
        throw new UnauthorizedException();
      }
      return {
        ...(await this.validate(payload)),
        expiresAt: payload.exp * 1000,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ.');
    }
  }
}
