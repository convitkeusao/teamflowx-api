import { INVALID_OTP_MESSAGE } from './email-otp.constants.js';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { enqueueWelcomeEmail } from '../../../common/mail/mail-outbox.js';

import {
  equalOtpHashes,
  hashEmailOtp,
  normalizeEmail,
} from './email-otp-code.js';
import {
  EMAIL_OTP_MAX_ATTEMPTS,
  EMAIL_OTP_PATTERN,
} from './email-otp.constants.js';

@Injectable()
export class EmailOtpService {
  private readonly pepper: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.pepper = config.getOrThrow<string>('OTP_PEPPER');
  }

  private async verifyOtp<T>(
    email: string,
    code: string,
    onVerified: (
      tx: Prisma.TransactionClient,
      email: string,
      otpId: string,
    ) => Promise<T>,
    deletionSessionId: string | null = null,
  ): Promise<T> {
    if (typeof code !== 'string' || !EMAIL_OTP_PATTERN.test(code)) {
      throw new BadRequestException(INVALID_OTP_MESSAGE);
    }

    email = normalizeEmail(email);
    const codeHash = hashEmailOtp(this.pepper, email, code);
    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${email}::text))`;
        const now = new Date();
        const otp = await tx.emailOtp.findFirst({
          where: {
            email,
            deletionSessionId,
            consumedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          orderBy: { createdAt: 'desc' },
        });
        if (!otp || otp.attempts >= EMAIL_OTP_MAX_ATTEMPTS) return null;

        const available = {
          id: otp.id,
          consumedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
          attempts: { lt: EMAIL_OTP_MAX_ATTEMPTS },
        };
        if (!equalOtpHashes(otp.codeHash, codeHash)) {
          await tx.emailOtp.updateMany({
            where: available,
            data: { attempts: { increment: 1 } },
          });
          return null;
        }
        const consumed = await tx.emailOtp.updateMany({
          where: { ...available, codeHash },
          data: {
            attempts: { increment: 1 },
            consumedAt: new Date(),
          },
        });
        if (consumed.count !== 1) return null;

        return { outcome: await onVerified(tx, email, otp.id) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    if (!result) throw new BadRequestException(INVALID_OTP_MESSAGE);
    return result.outcome;
  }

  async verifyDeletionOtp(
    email: string,
    code: string,
    sessionId: string,
    confirm: (tx: Prisma.TransactionClient) => Promise<boolean>,
  ): Promise<boolean> {
    return this.verifyOtp(
      email,
      code,
      async (tx, _email, otpId) => {
        const confirmed = await confirm(tx);
        if (!confirmed) {
          await tx.emailOtp.update({
            where: { id: otpId },
            data: { consumedAt: null, attempts: { decrement: 1 } },
          });
        }
        return confirmed;
      },
      sessionId,
    );
  }

  async verifyAuthOtp<T>(
    email: string,
    code: string,
    completeLogin: (userId: string, tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.verifyOtp(email, code, async (tx, normalizedEmail) => {
      const now = new Date();

      const [existingIdentity] = await tx.authIdentity.updateManyAndReturn({
        where: { provider: 'EMAIL', providerAccountId: normalizedEmail },
        data: { lastLoginAt: now },
        select: { userId: true },
      });
      if (existingIdentity) return completeLogin(existingIdentity.userId, tx);

      const created = await tx.user.createMany({
        data: {
          email: normalizedEmail,
          fullName: normalizedEmail.split('@')[0],
        },
        skipDuplicates: true,
      });
      const user = await tx.user.findUniqueOrThrow({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      if (created.count === 1) await enqueueWelcomeEmail(tx, user.id);
      const identity = await tx.authIdentity.create({
        data: {
          userId: user.id,
          provider: 'EMAIL',
          providerAccountId: normalizedEmail,
          email: normalizedEmail,
          emailVerifiedAt: now,
          lastLoginAt: now,
        },
        select: { userId: true },
      });

      return completeLogin(identity.userId, tx);
    });
  }

  async deleteExpired(olderThanDays = 7): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    const { count } = await this.prisma.emailOtp.deleteMany({
      where: { expiresAt: { lt: cutoff } },
    });
    return count;
  }
}
