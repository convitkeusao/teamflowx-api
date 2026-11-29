import { NestFactory } from '@nestjs/core';
import { MailWorkerModule } from './common/mail/mail-worker.module.js';

const app = await NestFactory.createApplicationContext(MailWorkerModule);
app.enableShutdownHooks();
