import { OTP_REQUEST_RESPONSE } from './email-otp.constants.js';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { SecretCipher } from '../../../common/crypto/secret-cipher.service.js';

import { hashEmailOtp, normalizeEmail } from './email-otp-code.js';
import {
  EMAIL_OTP_TTL_MS,
  DELETION_OTP_TTL_MS,
  EMAIL_OTP_RESEND_DELAY_MS,
  EMAIL_OTP_MAX_PER_HOUR,
  EMAIL_OTP_MAX_PER_IP_PER_HOUR,
} from './email-otp.constants.js';

@Injectable()
export class EmailOtpIssuerService {
  private readonly pepper: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipher,
    config: ConfigService,
  ) {
    this.pepper = config.getOrThrow<string>('OTP_PEPPER');
  }

  private async issueOtp(
    email: string,
    ip: string,
    deletionSessionId: string | null = null,
  ): Promise<boolean> {
    email = normalizeEmail(email);
    const requestIpHash = createHmac('sha256', this.pepper)
      .update(`ip:${ip.toLowerCase().replace(/^::ffff:/, '')}`)
      .digest('hex');
    const id = randomUUID();
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const codeHash = hashEmailOtp(this.pepper, email, code);
    const codeEncrypted = this.cipher.encrypt(code);
    const ttl = deletionSessionId ? DELETION_OTP_TTL_MS : EMAIL_OTP_TTL_MS;

    const [result] = await this.prisma.$queryRaw<{ queued: boolean }[]>`
      SELECT public.enqueue_email_otp(
        ${id}::uuid, ${email}::text, ${requestIpHash}::text,
        ${deletionSessionId}::uuid, ${codeHash}::text, ${codeEncrypted}::text,
        ${ttl}::integer, ${EMAIL_OTP_RESEND_DELAY_MS}::integer,
        ${EMAIL_OTP_MAX_PER_HOUR}::integer, ${EMAIL_OTP_MAX_PER_IP_PER_HOUR}::integer
      ) AS queued
    `;
    return result.queued;
  }

  async requestAuthOtp(email: string, ip: string) {
    if (!(await this.issueOtp(email, ip))) {
      throw new HttpException(
        'Đã gửi quá nhiều yêu cầu OTP. Vui lòng chờ trước khi thử lại.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return {
      ...OTP_REQUEST_RESPONSE,
      resendAfterSeconds: Math.ceil(EMAIL_OTP_RESEND_DELAY_MS / 1000),
    };
  }

  async requestDeletionOtp(email: string, ip: string, sessionId: string) {
    return this.issueOtp(email, ip, sessionId);
  }
}
