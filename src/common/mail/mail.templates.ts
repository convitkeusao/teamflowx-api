import { Injectable } from '@nestjs/common';
import { html, type Mailable } from '@nestjs/mail';
import {
  DELETION_OTP_TTL_MS,
  EMAIL_OTP_TTL_MS,
} from '../../modules/auth/email-otp/email-otp.constants.js';

@Injectable()
export class WelcomeMail implements Mailable<string> {
  render(name: string) {
    return {
      subject: 'Chào mừng bạn đến TeamflowX',
      html: html`<h1>Chào mừng ${name}!</h1>
        <p>Tài khoản TeamflowX của bạn đã được tạo.</p>`,
    };
  }
}

@Injectable()
export class EveningDigestMail implements Mailable<{
  day: string;
  count: number;
}> {
  render({ day, count }: { day: string; count: number }) {
    return {
      subject: 'Tóm tắt hoạt động TeamflowX',
      html: html`<h1>Hoạt động đến 18:00 ngày ${day}</h1>
        <p>
          Trong 24 giờ qua, có ${count} hoạt động liên quan đến công việc trong
          các project của bạn.
        </p>`,
    };
  }
}

@Injectable()
export class LoginOtpMail implements Mailable<string> {
  render(code: string) {
    const expiry = `Mã có hiệu lực trong ${EMAIL_OTP_TTL_MS / 60_000} phút và chỉ dùng được một lần.`;
    const security =
      'Không chia sẻ mã này với bất kỳ ai, kể cả nhân viên Teamflow.';
    const ignore = 'Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.';

    return {
      subject: `${code} là mã OTP Teamflow của bạn`,
      text: [
        'Xin chào,',
        `Mã OTP đăng nhập Teamflow của bạn là: ${code}\n${expiry}`,
        security,
        ignore,
        '— Đội ngũ Teamflow',
      ].join('\n\n'),
      html: html`<h1>Mã xác thực đăng nhập</h1>
        <p>Mã OTP đăng nhập Teamflow của bạn là <strong>${code}</strong>.</p>
        <p>${expiry}</p>
        <p>${security}</p>
        <p>${ignore}</p>`,
    };
  }
}

@Injectable()
export class AccountDeletionOtpMail implements Mailable<string> {
  render(code: string) {
    const expiry = `Mã có hiệu lực trong ${DELETION_OTP_TTL_MS / 60_000} phút.`;
    const ignore = 'Nếu bạn không yêu cầu xóa tài khoản, hãy bỏ qua email này.';

    return {
      subject: 'Xác nhận xóa tài khoản TeamflowX',
      text: `Mã xác nhận xóa tài khoản TeamflowX của bạn là ${code}. ${expiry} ${ignore}`,
      html: html`<p>
          Mã xác nhận xóa tài khoản TeamflowX của bạn là
          <strong>${code}</strong>.
        </p>
        <p>${expiry} ${ignore}</p>`,
    };
  }
}

@Injectable()
export class GroupInvitationMail implements Mailable<string> {
  render(url: string) {
    const expiry = 'Lời mời có hiệu lực trong 7 ngày.';

    return {
      subject: 'Lời mời tham gia project TeamflowX',
      text: `Bạn đã được mời tham gia một project trên TeamflowX. Đăng nhập bằng email này rồi mở liên kết để chấp nhận lời mời: ${url} (${expiry})`,
      html: html`<h1>Lời mời tham gia project</h1>
        <p>
          Bạn đã được mời tham gia một project trên TeamflowX. Đăng nhập bằng
          email này rồi mở liên kết bên dưới để chấp nhận:
        </p>
        <p><a href="${url}">Tham gia project</a></p>
        <p>${expiry} Nếu bạn không mong đợi lời mời này, hãy bỏ qua email.</p>`,
    };
  }
}
