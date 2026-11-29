// Các tác vụ định kỳ: dọn dữ liệu hết hạn, bảo trì hệ thống
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SessionService } from '../sessions/session.service.js';
import { EmailOtpService } from '../email-otp/email-otp.service.js';

@Injectable()
export class CleanupService {
  private readonly logger = new Logger(CleanupService.name);

  constructor(
    private readonly sessionService: SessionService,
    private readonly emailOtpService: EmailOtpService,
  ) {}

  // Chạy 3 giờ sáng hàng ngày: xóa bản ghi đã hết hạn.
  @Cron('0 3 * * *')
  async cleanupExpiredRecords() {
    const jobs: [string, Promise<number>][] = [
      ['auth_sessions', this.sessionService.deleteExpired()],
      ['email_otps', this.emailOtpService.deleteExpired()],
    ];

    const results = await Promise.allSettled(jobs.map(([, job]) => job));

    results.forEach((result, index) => {
      const [name] = jobs[index];
      if (result.status === 'fulfilled') {
        this.logger.log(`[cleanup] ${name}: deleted ${result.value} record(s)`);
      } else {
        this.logger.error(
          `[cleanup] ${name} failed`,
          result.reason instanceof Error ? result.reason.stack : undefined,
        );
      }
    });
  }
}
