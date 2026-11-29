import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import {
  SessionTokenService,
  hashRefreshToken,
  generateRefreshToken,
  getRefreshExpiry,
} from './session-token.service.js';
import { getSessionDeviceName } from './session-device.js';

@Injectable()
export class SessionService {
  constructor(
    private readonly tokens: SessionTokenService,
    private readonly prisma: PrismaService,
  ) {}

  async createSession(userId: string, tx: Prisma.TransactionClient, userAgent?: string) {
    const refreshToken = generateRefreshToken();

    const session = await tx.authSession.create({
      data: {
        userId,
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: getRefreshExpiry(),
        authenticatedAt: new Date(),
        deviceName: getSessionDeviceName(userAgent),
      },
    });

    const accessToken = await this.tokens.generateAccessToken(
      userId,
      session.id,
    );

    return {
      accessToken,
      refreshToken,
    };
  }

  async listActiveSessions(userId: string, currentSessionId: string, userAgent?: string) {
    const sessions = await this.prisma.authSession.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, deviceName: true, authenticatedAt: true, createdAt: true },
    });

    return sessions.map((session) => {
      const current = session.id === currentSessionId;
      return {
        id: session.id,
        current,
        deviceName: session.deviceName ?? (current ? getSessionDeviceName(userAgent) : null),
        firstUsedAt: session.authenticatedAt ?? session.createdAt,
        lastActiveAt: session.createdAt,
      };
    });
  }

  async revokeAllSessions(userId: string, tx?: Prisma.TransactionClient) {
    const db = tx ?? this.prisma;

    await db.authSession.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }

  async deleteExpired(olderThanDays = 7): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);

    const { count } = await this.prisma.authSession.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });

    return count;
  }
}
