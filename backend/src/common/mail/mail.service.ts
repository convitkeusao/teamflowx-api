import { Injectable } from '@nestjs/common';
import { Mailer, type MailDeliveryOptions } from '@nestjs/mail';
import {
  AccountDeletionOtpMail,
  EveningDigestMail,
  GroupInvitationMail,
  LoginOtpMail,
  WelcomeMail,
} from './mail.templates.js';

@Injectable()
export class MailService {
  constructor(private readonly mailer: Mailer) {}

  async sendOtp(
    to: string,
    data: string,
    deletion: boolean,
    options: MailDeliveryOptions,
  ) {
    await this.mailer.send(deletion ? AccountDeletionOtpMail : LoginOtpMail, {
      to,
      data,
      ...options,
    });
  }

  async sendGroupInvitation(
    to: string,
    data: string,
    options: MailDeliveryOptions,
  ) {
    await this.mailer.send(GroupInvitationMail, { to, data, ...options });
  }

  async sendWelcome(to: string, data: string, options: MailDeliveryOptions) {
    await this.mailer.send(WelcomeMail, { to, data, ...options });
  }

  async sendDigest(
    to: string,
    data: { day: string; count: number },
    options: MailDeliveryOptions,
  ) {
    await this.mailer.send(EveningDigestMail, { to, data, ...options });
  }
}
