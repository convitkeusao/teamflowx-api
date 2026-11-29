import { Injectable, UnauthorizedException } from '@nestjs/common';
import { SessionService } from '../sessions/session.service.js';
import { MfaPendingService, type MfaChallenge } from './mfa-pending.service.js';
import { TotpAttemptsService } from '../totp/totp-attempts.service.js';
import { TotpService } from '../totp/totp.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';

type PublicUser = {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
};

export type LoginOutcome =
  | {
      status: 'authenticated';
      accessToken: string;
      refreshToken: string;
      user: PublicUser;
    }
  | { status: 'totp_required'; pendingToken: string };

@Injectable()
export class LoginFlowService {
  constructor(
    private readonly sessions: SessionService,
    private readonly mfaPending: MfaPendingService,
    private readonly attempts: TotpAttemptsService,
    private readonly totp: TotpService,
  ) {}

  /** Gọi sau khi đã chứng minh danh tính (OTP đúng hoặc OAuth thành công). */
  async complete(
    userId: string,
    transaction?: Prisma.TransactionClient,
    userAgent?: string,
  ): Promise<LoginOutcome> {
    return this.attempts.withLock(
      userId,
      async (tx) => {
        const user = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: {
            id: true,
            email: true,
            fullName: true,
            avatarUrl: true,
            security: { select: { totpEnabledAt: true } },
          },
        });
        if (user.security?.totpEnabledAt) {
          return {
            status: 'totp_required',
            pendingToken: await this.mfaPending.issue(userId, tx),
          };
        }

        const tokens = await this.sessions.createSession(userId, tx, userAgent);
        return {
          status: 'authenticated',
          ...tokens,
          user: {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            avatarUrl: user.avatarUrl,
          },
        };
      },
      transaction,
    );
  }

  /** Cấp session. Dùng cả cho nhánh không có 2FA lẫn sau khi nhập đúng mã. */
  async verifyMfa(
    challenge: MfaChallenge,
    code: string,
    userAgent?: string,
  ): Promise<Extract<LoginOutcome, { status: 'authenticated' }>> {
    const { userId, id, expiresAt } = challenge;
    const outcome = await this.attempts.verify(userId, async (tx) => {
      const security = await tx.userSecurity.findUnique({
        where: { userId },
        select: { mfaPendingId: true, totpEnabledAt: true },
      });
      if (
        !security?.totpEnabledAt ||
        security.mfaPendingId !== id ||
        expiresAt <= Date.now()
      ) {
        throw new UnauthorizedException(
          'Phiên xác thực đã hết hạn hoặc đã được sử dụng.',
        );
      }
      if (!(await this.totp.verifySecondFactor(userId, code, tx))) return null;
      await tx.userSecurity.update({
        where: { userId },
        data: { mfaPendingId: null },
      });
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { id: true, email: true, fullName: true, avatarUrl: true },
      });
      const tokens = await this.sessions.createSession(userId, tx, userAgent);
      return { status: 'authenticated' as const, ...tokens, user };
    });
    if (!outcome) throw new UnauthorizedException('Mã xác thực không đúng.');
    return outcome;
  }
}
