import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import {
  LogMailTransport,
  MailModule as NestMailModule,
  SmtpTransport,
} from '@nestjs/mail';
import { MailService } from './mail.service.js';
import { BrevoTransport } from './brevo.transport.js';
import {
  AccountDeletionOtpMail,
  EveningDigestMail,
  GroupInvitationMail,
  LoginOtpMail,
  WelcomeMail,
} from './mail.templates.js';

@Module({
  imports: [
    NestMailModule.forRootAsync({
      isGlobal: false,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const isDevelopment = config.get('NODE_ENV') === 'development';
        const user = config.get<string>('MAIL_USER');
        const pass = config.get<string>('MAIL_PASS');
        const brevoApiKey = config.get<string>('BREVO_API_KEY')?.trim();
        const sender = config.get<string>('MAIL_SENDER');
        if (!isDevelopment && brevoApiKey && !sender?.trim()) {
          throw new Error('MAIL_SENDER must be configured when using BREVO_API_KEY.');
        }
        return {
          from: {
            name: config.get<string>('MAIL_FROM_NAME') ?? 'Teamflow',
            address: sender ?? user ?? 'teamflow@example.test',
          },
          retry: false as const,
          transport: isDevelopment
            ? new LogMailTransport()
            : brevoApiKey
              ? new BrevoTransport(brevoApiKey)
              : new SmtpTransport({
                  host: config.get<string>('MAIL_HOST'),
                  port: Number(config.get('MAIL_PORT') ?? 587),
                  auth: user && pass ? { user, pass } : undefined,
                  pool: { maxConnections: 2, maxMessages: 100 },
                  timeouts: {
                    connect: '10s',
                    greeting: '10s',
                    command: '30s',
                    data: '30s',
                  },
                }),
        };
      },
    }),
  ],
  providers: [
    MailService,
    AccountDeletionOtpMail,
    GroupInvitationMail,
    LoginOtpMail,
    WelcomeMail,
    EveningDigestMail,
  ],
  exports: [MailService],
})
export class MailModule {}
