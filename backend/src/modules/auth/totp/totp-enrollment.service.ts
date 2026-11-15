import * as OTPAuth from 'otpauth';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { SecretCipher } from '../../../common/crypto/secret-cipher.service.js';
import { TotpAttemptsService } from './totp-attempts.service.js';
import { TOTP_SETUP_TTL_MS } from './totp.constants.js';
import {
  buildTotp,
  matchTotpStep,
  generateRecoveryCodes,
  hashRecoveryCode,
} from './totp-code.js';

@Injectable()
export class TotpEnrollmentService {
  constructor(
    private cipher: SecretCipher,
    private attempts: TotpAttemptsService,
  ) {}

  async setup(userId: string) {
    return this.attempts.withLock(userId, async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          email: true,
          security: {
            select: {
              totpEnabledAt: true,
              totpPendingSecretEnc: true,
              totpPendingExpiresAt: true,
            },
          },
        },
      });
      if (user.security?.totpEnabledAt) {
        throw new ConflictException('2FA đã được bật.');
      }

      const pending = user.security;
      if (
        pending?.totpPendingSecretEnc &&
        pending.totpPendingExpiresAt &&
        pending.totpPendingExpiresAt > new Date()
      ) {
        return this.setupResponse(
          this.cipher.decrypt(pending.totpPendingSecretEnc),
          user.email,
        );
      }

      const secret = new OTPAuth.Secret({ size: 20 }).base32;
      const enrollment = {
        totpPendingSecretEnc: this.cipher.encrypt(secret),
        totpPendingExpiresAt: new Date(Date.now() + TOTP_SETUP_TTL_MS),
      };
      await tx.userSecurity.upsert({
        where: { userId },
        create: {
          userId,
          ...enrollment,
        },
        update: enrollment,
      });

      return this.setupResponse(secret, user.email);
    });
  }

  private setupResponse(secret: string, email: string) {
    return {
      otpauthUrl: buildTotp(secret, email).toString(),
      manualKey: secret, // để user nhập tay nếu không quét được QR
    };
  }

  /**
   * Xác nhận mã TOTP và bật 2FA: lưu secret chính thức + phát recovery codes.
   */
  async enable(userId: string, code: string, keepSessionId: string) {
    const result = await this.attempts.verify(userId, async (tx) => {
      const security = await tx.userSecurity.findUnique({
        where: { userId },
        select: {
          totpPendingSecretEnc: true,
          totpPendingExpiresAt: true,
          totpEnabledAt: true,
        },
      });
      if (security?.totpEnabledAt) {
        throw new ConflictException('2FA đã được bật.');
      }
      if (!security?.totpPendingSecretEnc) {
        throw new BadRequestException('Chưa bắt đầu thiết lập 2FA.');
      }
      if (
        !security.totpPendingExpiresAt ||
        security.totpPendingExpiresAt <= new Date()
      ) {
        throw new BadRequestException(
          'Thiết lập 2FA đã hết hạn. Vui lòng bắt đầu lại.',
        );
      }

      const step = matchTotpStep(
        this.cipher.decrypt(security.totpPendingSecretEnc),
        code.trim(),
      );
      if (step === null) return null;

      const recoveryCodes = generateRecoveryCodes();

      await tx.userSecurity.update({
        where: { userId },
        data: {
          totpSecretEnc: security.totpPendingSecretEnc,
          totpPendingSecretEnc: null,
          totpPendingExpiresAt: null,
          mfaPendingId: null,
          totpEnabledAt: new Date(),
          totpLastUsedStep: step,
        },
      });
      await tx.userRecoveryCode.deleteMany({ where: { userId } });
      await tx.userRecoveryCode.createMany({
        data: recoveryCodes.map((c) => ({
          userId,
          codeHash: hashRecoveryCode(c),
        })),
      });

      // Thu hồi các phiên khác, giữ phiên hiện tại
      await tx.authSession.updateMany({
        where: {
          userId,
          id: { not: keepSessionId },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      return { recoveryCodes }; // chỉ hiện một lần này
    });
    if (!result) throw new BadRequestException('Mã xác thực không đúng.');
    return result;
  }
}
