import { MAX_FAILED_ATTEMPTS, LOCK_MS } from './totp.constants.js';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../prisma/prisma.service.js';

@Injectable()
export class TotpAttemptsService {
  constructor(private readonly prisma: PrismaService) {}

  withLock<T>(
    userId: string,
    run: (tx: Prisma.TransactionClient) => Promise<T>,
    transaction?: Prisma.TransactionClient,
  ) {
    const runWithLock = async (tx: Prisma.TransactionClient) => {
      const lockKey = `totp:${userId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      return run(tx);
    };
    if (transaction) return runWithLock(transaction);
    return this.prisma.$transaction(runWithLock, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }

  verify<T>(
    userId: string,
    run: (tx: Prisma.TransactionClient) => Promise<T | null>,
    transaction?: Prisma.TransactionClient,
  ): Promise<T | null> {
    return this.withLock(
      userId,
      async (tx) => {
        const security = await tx.userSecurity.findUnique({
          where: { userId },
          select: { totpLockedUntil: true, totpFailedAttempts: true },
        });
        if (
          security?.totpLockedUntil &&
          security.totpLockedUntil > new Date()
        ) {
          throw new HttpException(
            'Thử sai quá nhiều lần. Vui lòng thử lại sau ít phút.',
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }

        const result = await run(tx);
        if (security) {
          const attempts =
            result === null ? security.totpFailedAttempts + 1 : 0;
          const locked = attempts >= MAX_FAILED_ATTEMPTS;
          await tx.userSecurity.update({
            where: { userId },
            data: {
              totpFailedAttempts: locked ? 0 : attempts,
              totpLockedUntil: locked ? new Date(Date.now() + LOCK_MS) : null,
            },
          });
        }
        return result;
      },
      transaction,
    );
  }
}
