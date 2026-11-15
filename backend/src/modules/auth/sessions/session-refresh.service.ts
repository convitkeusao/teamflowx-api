import { REFRESH_REUSE_LEEWAY_MS } from './session.constants.js';
import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { Prisma } from '../../../generated/prisma/client.js';
import {
  SessionTokenService,
  hashRefreshToken,
  generateRefreshToken,
  getRefreshExpiry,
} from './session-token.service.js';
import { getSessionDeviceName } from './session-device.js';

@Injectable()
export class SessionRefreshService {
  constructor(
    private readonly tokens: SessionTokenService,
    private readonly prisma: PrismaService,
  ) {}

  async rotateRefreshToken(refreshToken: string, userAgent?: string) {
    const tokenHash = hashRefreshToken(refreshToken);
    const newRefreshToken = generateRefreshToken();
    const newSessionId = randomUUID();
    const newTokenHash = hashRefreshToken(newRefreshToken);

    const rotation = await this.prisma.$transaction(
      async (tx) => {
        const oldSession = await tx.authSession.findUnique({
          where: { tokenHash },
          include: {
            user: {
              select: {
                id: true,
                email: true,
                fullName: true,
                avatarUrl: true,
              },
            },
          },
        });

        if (!oldSession) {
          throw new UnauthorizedException('Phiên đăng nhập không hợp lệ.');
        }

        const now = new Date();
        const updateOld = await tx.authSession.updateMany({
          where: {
            id: oldSession.id,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: {
            revokedAt: now,
            lastUsedAt: now,
            replacedBySessionId: newSessionId,
          },
        });

        if (updateOld.count !== 1) {
          const currentSession = await tx.authSession.findUnique({
            where: { id: oldSession.id },
            select: {
              revokedAt: true,
              replacedBySessionId: true,
            },
          });

          if (
            !currentSession?.revokedAt ||
            !currentSession.replacedBySessionId
          ) {
            return { status: 'invalid' } as const;
          }
          if (
            Date.now() - currentSession.revokedAt.getTime() <
            REFRESH_REUSE_LEEWAY_MS
          ) {
            return { status: 'conflict' } as const;
          }
          await this.revokeSessionChain(tx, oldSession.id, oldSession.userId);
          return { status: 'reused' } as const;
        }

        await tx.authSession.create({
          data: {
            id: newSessionId,
            userId: oldSession.userId,
            tokenHash: newTokenHash,
            expiresAt: getRefreshExpiry(),
            authenticatedAt: oldSession.authenticatedAt ?? oldSession.createdAt,
            deviceName: oldSession.deviceName ?? getSessionDeviceName(userAgent),
          },
        });

        const accessToken = await this.tokens.generateAccessToken(
          oldSession.userId,
          newSessionId,
        );

        return {
          status: 'rotated',
          tokens: {
            accessToken,
            refreshToken: newRefreshToken,
            user: {
              id: oldSession.user.id,
              email: oldSession.user.email,
              fullName: oldSession.user.fullName,
              avatarUrl: oldSession.user.avatarUrl,
            },
          },
        } as const;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );

    if (rotation.status === 'rotated') return rotation.tokens;
    if (rotation.status === 'reused') {
      throw new UnauthorizedException(
        'Phát hiện sử dụng lại token cũ. Phiên đăng nhập liên quan đã bị thu hồi.',
      );
    }
    if (rotation.status === 'conflict') {
      throw new ConflictException({
        code: 'REFRESH_IN_PROGRESS',
        message: 'Phiên đăng nhập vừa được làm mới.',
      });
    }
    throw new UnauthorizedException(
      'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.',
    );
  }

  async revokeSession(refreshToken: string) {
    const tokenHash = hashRefreshToken(refreshToken);
    await this.prisma.$transaction(
      async (tx) => {
        const session = await tx.authSession.findUnique({
          where: { tokenHash },
          select: { id: true, userId: true },
        });
        if (session)
          await this.revokeSessionChain(tx, session.id, session.userId);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async revokeSessionById(userId: string, sessionId: string, currentSessionId: string) {
    return this.prisma.$transaction(
      (tx) => this.revokeSessionChain(tx, sessionId, userId, currentSessionId),
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async revokeSessionChain(
    tx: Prisma.TransactionClient,
    firstSessionId: string,
    userId: string,
    currentSessionId?: string,
  ) {
    let id: string | null = firstSessionId;
    let currentSessionRevoked = false;
    while (id) {
      const revoked = await tx.authSession.updateMany({
        where: { id, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (id === currentSessionId) currentSessionRevoked = true;
      if (revoked.count !== 0) return currentSessionRevoked;

      // If rotation won the row update, read its committed replacement.
      const replacement: { replacedBySessionId: string | null } | null =
        await tx.authSession.findFirst({
          where: { id, userId },
          select: { replacedBySessionId: true },
        });
      id = replacement?.replacedBySessionId ?? null;
    }
    return currentSessionRevoked;
  }
}
