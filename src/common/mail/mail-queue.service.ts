import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, Interval } from '@nestjs/schedule';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { MAX_DELIVERY_ATTEMPTS } from '../../modules/auth/email-otp/email-otp.constants.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MailDeliveryService, type EmailJob } from './mail-delivery.service.js';

const queueName = 'mail';
const completedAgeSeconds = 24 * 60 * 60;
const failedAgeSeconds = 7 * completedAgeSeconds;

@Injectable()
export class MailQueueService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(MailQueueService.name);
  private readonly redis: Redis;
  private readonly queue: Queue<EmailJob>;
  private readonly worker: Worker<EmailJob>;
  private closing = false;
  private relay: Promise<void> | undefined;
  private cleanup: Promise<void> | undefined;

  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
    delivery: MailDeliveryService,
  ) {
    const url = config.getOrThrow<string>('REDIS_URL');
    const prefix = config.get<string>('MAIL_QUEUE_PREFIX', 'teamflowx');
    this.redis = new Redis(url, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 5_000,
    });
    this.redis.on('error', () => {});
    this.queue = new Queue<EmailJob>(queueName, {
      prefix,
      connection: this.redis,
      defaultJobOptions: {
        attempts: MAX_DELIVERY_ATTEMPTS,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: { age: completedAgeSeconds, count: 10_000 },
        removeOnFail: { age: failedAgeSeconds, count: 10_000 },
      },
    });
    this.worker = new Worker<EmailJob>(
      queueName,
      (job) => delivery.deliver(job),
      {
        prefix,
        connection: { url, maxRetriesPerRequest: null },
        autorun: false,
        concurrency: 2,
      },
    );
    this.queue.on('error', (error) => this.logger.warn(error.message));
    this.worker.on('error', (error) => this.logger.warn(error.message));
    this.worker.on('failed', (job) => {
      if (job) this.logger.warn('Mail job failed: ' + job.id);
    });
  }

  onApplicationBootstrap() {
    void this.worker
      .run()
      .catch((error: Error) => this.logger.error(error.message));
  }

  @Interval(2_000)
  relayPending() {
    if (this.closing || this.relay || this.redis.status !== 'ready') return;
    this.relay = this.publishPending()
      .catch((error: Error) => {
        this.logger.warn(error.message);
      })
      .finally(() => {
        this.relay = undefined;
      });
    return this.relay;
  }

  private async publishPending() {
    const now = new Date();
    const nextEnqueueAt = new Date(now.getTime() + 60_000);
    const [otps, outbox] = await Promise.all([
      this.prisma.emailOtp.findMany({
        where: {
          sentAt: null,
          revokedAt: null,
          consumedAt: null,
          codeEncrypted: { not: null },
          expiresAt: { gt: now },
          deliveryAttempts: { lt: MAX_DELIVERY_ATTEMPTS },
          OR: [
            { deliveryNextAttemptAt: null },
            { deliveryNextAttemptAt: { lte: now } },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
        select: { id: true },
      }),
      this.prisma.mailOutbox.findMany({
        where: { finishedAt: null, nextEnqueueAt: { lte: now } },
        orderBy: { nextEnqueueAt: 'asc' },
        take: 100,
        select: { id: true },
      }),
    ]);
    const jobs: EmailJob[] = [
      ...otps.map(({ id }) => ({ source: 'otp' as const, id })),
      ...outbox.map(({ id }) => ({ source: 'outbox' as const, id })),
    ];
    if (!jobs.length || this.closing) return;
    await this.queue.addBulk(
      jobs.map((data) => ({
        name: 'deliver',
        data,
        opts: { jobId: data.source + '-' + data.id },
      })),
    );
    await Promise.all([
      this.prisma.emailOtp.updateMany({
        where: {
          id: { in: otps.map(({ id }) => id) },
          sentAt: null,
          revokedAt: null,
          consumedAt: null,
        },
        data: { deliveryNextAttemptAt: nextEnqueueAt },
      }),
      this.prisma.mailOutbox.updateMany({
        where: { id: { in: outbox.map(({ id }) => id) }, finishedAt: null },
        data: { nextEnqueueAt },
      }),
    ]);
  }

  @Cron('0 3 * * *', { timeZone: 'Asia/Ho_Chi_Minh', waitForCompletion: true })
  cleanQueue() {
    if (this.closing || this.redis.status !== 'ready') return;
    this.cleanup = Promise.all([
      this.queue.clean(completedAgeSeconds * 1000, 10_000, 'completed'),
      this.queue.clean(failedAgeSeconds * 1000, 10_000, 'failed'),
    ])
      .then(() => {})
      .catch((error: Error) => {
        this.logger.warn(error.message);
      })
      .finally(() => {
        this.cleanup = undefined;
      });
    return this.cleanup;
  }

  async onModuleDestroy() {
    this.closing = true;
    try {
      await Promise.all([this.relay, this.cleanup, this.worker.close()]);
      await this.queue.close();
    } finally {
      this.redis.disconnect();
    }
  }
}
