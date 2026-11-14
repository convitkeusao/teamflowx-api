import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LocksModule } from '@nestjs/locks';
import { ScheduleModule } from '@nestjs/schedule';
import { CryptoModule } from '../crypto/crypto.module.js';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { MailDeliveryService } from './mail-delivery.service.js';
import { MailDigestService } from './mail-digest.service.js';
import { MailLockStore } from './mail-lock.store.js';
import { MailQueueService } from './mail-queue.service.js';
import { MailModule } from './mail.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env', '.env.local'],
    }),
    ScheduleModule.forRoot(),
    LocksModule.forRoot({ ttl: '60s' }),
    PrismaModule,
    CryptoModule,
    MailModule,
  ],
  providers: [
    MailLockStore,
    MailDeliveryService,
    MailDigestService,
    MailQueueService,
  ],
})
export class MailWorkerModule {}
