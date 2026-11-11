import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { EmailOtpIssuerService } from '../auth/email-otp/email-otp-issuer.service.js';
import { EmailOtpService } from '../auth/email-otp/email-otp.service.js';
import { DELETION_OTP_TTL_MS } from '../auth/email-otp/email-otp.constants.js';
import { TotpAttemptsService } from '../auth/totp/totp-attempts.service.js';
import { TotpService } from '../auth/totp/totp.service.js';
import type { AuthenticatedUser } from '../auth/strategies/jwt.strategy.js';
import type { DeleteUserAccountDto } from './dto/delete-user-account.dto.js';

const userProfileSelect = {
  id: true,
  email: true,
  fullName: true,
  avatarUrl: true,
  createdAt: true,
  updatedAt: true,
  identities: {
    where: { provider: 'GITHUB' },
    select: { username: true },
  },
} satisfies Prisma.UserSelect;

function toUserProfile(
  user: Prisma.UserGetPayload<{ select: typeof userProfileSelect }>,
) {
  const { identities, ...profile } = user;
  return {
    ...profile,
    username: identities[0]?.username ?? null,
  };
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otpIssuer: EmailOtpIssuerService,
    private readonly otp: EmailOtpService,
    private readonly totp: TotpService,
    private readonly attempts: TotpAttemptsService,
  ) {}

  async getProfile(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: userProfileSelect,
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy người dùng.');
    }

    return toUserProfile(user);
  }

  async requestDeletionOtp(user: AuthenticatedUser, ip: string) {
    await this.assertNoMemberships(this.prisma, user.id);
    const account = await this.getDeletionAccount(this.prisma, user);
    if (
      !(await this.otpIssuer.requestDeletionOtp(account.email, ip, user.sid))
    ) {
      throw new HttpException(
        'Bạn đã yêu cầu quá nhiều mã. Vui lòng thử lại sau.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return {
      expiresIn: DELETION_OTP_TTL_MS / 1000,
      totpRequired: Boolean(account.security?.totpEnabledAt),
    };
  }

  async deleteAccount(user: AuthenticatedUser, dto: DeleteUserAccountDto) {
    if (!user.email) throw new UnauthorizedException();
    try {
      const confirmed = await this.otp.verifyDeletionOtp(
        user.email,
        dto.code,
        user.sid,
        (tx) =>
          this.attempts.withLock(
            user.id,
            async (lockedTx) => {
              await this.assertNoMemberships(lockedTx, user.id);
              const account = await this.getDeletionAccount(lockedTx, user);
              if (account.security?.totpEnabledAt) {
                const code = dto.totpCode;
                if (!code) {
                  throw new ForbiddenException({
                    code: 'TOTP_REQUIRED',
                    message: 'Vui lòng nhập mã xác thực hai bước.',
                  });
                }
                const verified = await this.attempts.verify(
                  user.id,
                  async (verificationTx) =>
                    (await this.totp.verifySecondFactor(
                      user.id,
                      code,
                      verificationTx,
                    ))
                      ? true
                      : null,
                  lockedTx,
                );
                if (!verified) return false;
              }

              await lockedTx.emailOtp.deleteMany({
                where: { email: account.email },
              });
              await lockedTx.user.delete({ where: { id: user.id } });
              return true;
            },
            tx,
          ),
      );
      if (!confirmed)
        throw new UnauthorizedException('Mã xác thực hai bước không đúng.');
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2003') throw this.groupsRemaining();
        if (error.code === 'P2025') {
          throw new NotFoundException('Không tìm thấy người dùng.');
        }
      }
      throw error;
    }

    return { message: 'Tài khoản đã được xóa.' };
  }

  private async assertNoMemberships(
    tx: Prisma.TransactionClient,
    userId: string,
  ) {
    const membership = await tx.membership.findFirst({
      where: { userId },
      select: { id: true },
    });
    if (membership) throw this.groupsRemaining();
  }

  private async getDeletionAccount(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
  ) {
    const session = await tx.authSession.findFirst({
      where: {
        id: user.sid,
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        user: {
          select: {
            email: true,
            security: { select: { totpEnabledAt: true } },
          },
        },
      },
    });
    if (!session || session.user.email !== user.email)
      throw new UnauthorizedException();
    return session.user;
  }

  private groupsRemaining() {
    return new ConflictException({
      code: 'GROUP_MEMBERSHIPS_REMAIN',
      message: 'Vui lòng rời tất cả các project trước khi xóa tài khoản.',
    });
  }
}
