import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EmailOtpModule } from '../auth/email-otp/email-otp.module.js';
import { TotpModule } from '../auth/totp/totp.module.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [AuthModule, EmailOtpModule, TotpModule],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
