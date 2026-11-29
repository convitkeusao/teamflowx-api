import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { SecretCipher } from '../../../common/crypto/secret-cipher.service.js';
import { TotpAttemptsService } from './totp-attempts.service.js';
import { matchTotpStep, hashRecoveryCode } from './totp-code.js';

@Injectable()
export class TotpService {
  constructor(
    private cipher: SecretCipher,
    private attempts: TotpAttemptsService,
  ) {}

  async verifySecondFactor(
    userId: string,
    rawCode: string,
    db: Prisma.TransactionClient,
  ): Promise<boolean> {
    const security = await db.userSecurity.findUnique({
      where: { userId },
      select: { totpSecretEnc: true, totpEnabledAt: true },
    });
    if (!security?.totpEnabledAt || !security.totpSecretEnc) return false;

    const code = rawCode.trim().replace(/\s/g, '');

    if (/^\d{6}$/.test(code)) {
      const step = matchTotpStep(
        this.cipher.decrypt(security.totpSecretEnc),
        code,
      );
      if (step === null) return false;
      // Chống dùng lại: chỉ thành công nếu step lớn hơn step đã dùng (atomic)
      const { count } = await db.userSecurity.updateMany({
        where: {
          userId,
          OR: [{ totpLastUsedStep: null }, { totpLastUsedStep: { lt: step } }],
        },
        data: { totpLastUsedStep: step },
      });
      return count === 1;
    }

    // Recovery code: đánh dấu đã dùng bằng một lệnh atomic
    const { count } = await db.userRecoveryCode.updateMany({
      where: {
        userId,
        codeHash: hashRecoveryCode(code),
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });
    return count === 1;
  }

  /** Tắt 2FA sau khi kiểm tra mã xác thực hiện tại. */
  async disable(userId: string, currentSessionId: string, code: string) {
    const result = await this.attempts.verify(userId, async (tx) => {
      const security = await tx.userSecurity.findUnique({
        where: { userId },
        select: { totpEnabledAt: true },
      });
      if (!security?.totpEnabledAt) {
        throw new BadRequestException('2FA chưa được bật.');
      }

      const codeOk = await this.verifySecondFactor(userId, code, tx);
      if (!codeOk) return null;

      await tx.userSecurity.update({
        where: { userId },
        data: {
          totpSecretEnc: null,
          totpPendingSecretEnc: null,
          totpPendingExpiresAt: null,
          mfaPendingId: null,
          totpEnabledAt: null,
          totpLastUsedStep: null,
        },
      });
      await tx.userRecoveryCode.deleteMany({ where: { userId } });
      // Thu hồi các phiên khác, giữ phiên hiện tại
      await tx.authSession.updateMany({
        where: {
          userId,
          id: { not: currentSessionId },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      return true;
    });
    if (!result) throw new UnauthorizedException('Mã xác thực không đúng.');
  }
}
