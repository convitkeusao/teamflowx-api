import { Module } from '@nestjs/common';
import { EmailOtpModule } from '../email-otp/email-otp.module.js';
import { SessionModule } from '../sessions/session.module.js';
import { CleanupService } from './cleanup.service.js';

@Module({
  imports: [EmailOtpModule, SessionModule],
  providers: [CleanupService],
})
export class JobsModule {}
