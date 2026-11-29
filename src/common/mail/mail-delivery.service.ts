import { Injectable, Logger } from '@nestjs/common';
import { MailError, type MailDeliveryOptions } from '@nestjs/mail';
import { UnrecoverableError, type Job } from 'bullmq';
import { MAX_DELIVERY_ATTEMPTS } from '../../modules/auth/email-otp/email-otp.constants.js';
import type { MailOutbox, Prisma } from '../../generated/prisma/client.js';
import { SecretCipher } from '../crypto/secret-cipher.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { digestActivityCount } from './mail-digest.service.js';
import { MailService } from './mail.service.js';

export type EmailJob = { source: 'otp' | 'outbox'; id: string };

@Injectable()
export class MailDeliveryService {
  private readonly logger = new Logger(MailDeliveryService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipher,
    private readonly mail: MailService,
  ) {}

  async deliver(job: Job<EmailJob>) {
    const { source, id } = job.data;
    const key = source + '-' + id;
    const finalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const failure = await this.prisma.$transaction(
      async (tx) => {
        // Serialize duplicate jobs even across Redis restarts or different workers.
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
        const options = {
          idempotencyKey: key,
          signal: AbortSignal.timeout(25_000),
        };
        if (source === 'otp')
          return this.deliverOtp(tx, id, options, finalAttempt);

        const row = await tx.mailOutbox.findUnique({ where: { id } });
        if (!row || row.finishedAt) return;
        let outcome: 'sent' | 'skipped' | 'failed';
        let sendFailure: Error | undefined;
        try {
          outcome = (await this.deliverOutbox(tx, row, options))
            ? 'sent'
            : 'skipped';
        } catch (error) {
          sendFailure = this.deliveryError(error);
          if (!finalAttempt && !(sendFailure instanceof UnrecoverableError))
            return sendFailure;
          outcome = 'failed';
        }
        await tx.mailOutbox.update({
          where: { id },
          data: { finishedAt: new Date(), outcome, secret: null },
        });
        if (outcome === 'failed' && row.kind === 'invitation' && row.context) {
          await tx.groupInvitation.updateMany({
            where: {
              id: row.reference,
              tokenHash: row.context,
              acceptedAt: null,
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
        }
        return sendFailure;
      },
      { timeout: 60_000, isolationLevel: 'ReadCommitted' },
    );
    if (failure) throw failure;
  }

  private async deliverOtp(
    tx: Prisma.TransactionClient,
    id: string,
    options: MailDeliveryOptions,
    finalAttempt: boolean,
  ) {
    const [active] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM email_otps WHERE id = ${id}::uuid
        AND sent_at IS NULL AND revoked_at IS NULL AND consumed_at IS NULL
        AND expires_at > clock_timestamp() AND code_encrypted IS NOT NULL
        AND delivery_attempts < ${MAX_DELIVERY_ATTEMPTS}
      FOR UPDATE
    `;
    if (!active) return;
    const otp = await tx.emailOtp.findUniqueOrThrow({ where: { id } });
    const deliveryAttempt = {
      deliveryAttempts: { increment: 1 },
      deliveryLastAttemptAt: new Date(),
    };
    try {
      await this.mail.sendOtp(
        otp.email,
        this.cipher.decrypt(otp.codeEncrypted!),
        otp.deletionSessionId !== null,
        options,
      );
    } catch (error) {
      const failure = this.deliveryError(error);
      const exhausted =
        finalAttempt ||
        failure instanceof UnrecoverableError ||
        otp.deliveryAttempts + 1 >= MAX_DELIVERY_ATTEMPTS;
      await tx.emailOtp.update({
        where: { id },
        data: {
          ...deliveryAttempt,
          ...(exhausted ? { revokedAt: new Date(), codeEncrypted: null } : {}),
        },
      });
      return exhausted ? new UnrecoverableError(failure.message) : failure;
    }
    await tx.emailOtp.update({
      where: { id },
      data: {
        ...deliveryAttempt,
        sentAt: new Date(),
        codeEncrypted: null,
        deliveryNextAttemptAt: null,
      },
    });
  }

  private async deliverOutbox(
    tx: Prisma.TransactionClient,
    row: MailOutbox,
    options: MailDeliveryOptions,
  ): Promise<boolean> {
    if (row.kind === 'invitation') {
      if (!row.context || !row.secret) return false;
      const invitation = await tx.groupInvitation.findFirst({
        where: {
          id: row.reference,
          tokenHash: row.context,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { email: true },
      });
      if (!invitation) return false;
      await this.mail.sendGroupInvitation(
        invitation.email,
        this.cipher.decrypt(row.secret),
        options,
      );
      return true;
    }

    const user = await tx.user.findUnique({
      where: { id: row.reference },
      select: { email: true, fullName: true },
    });
    if (!user) return false;
    if (row.kind === 'welcome') {
      await this.mail.sendWelcome(user.email, user.fullName, options);
      return true;
    }
    if (row.kind === 'digest' && row.context) {
      const count = await digestActivityCount(tx, row.reference, row.context);
      if (!count) return false;
      await this.mail.sendDigest(
        user.email,
        { day: row.context, count },
        options,
      );
      return true;
    }
    return false;
  }

  private deliveryError(error: unknown) {
    if (error instanceof MailError && typeof error.code === 'number') {
      this.logger.warn(`Mail transport rejected delivery with code ${error.code}.`);
    }
    // Failed jobs are stored in Redis. Keep addresses, codes and links out of the reason.
    return error instanceof MailError && error.permanent
      ? new UnrecoverableError('Mail delivery rejected permanently')
      : new Error('Mail delivery failed');
  }
}
