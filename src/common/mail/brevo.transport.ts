import {
  MailMessageError,
  MailProviderError,
  MailTransport,
  type MailAddress,
  type MailMessage,
  type MailTransportSendOptions,
} from '@nestjs/mail';
import { createHash } from 'node:crypto';

function brevoAddress({ address, name }: MailAddress) {
  return { email: address, name };
}

function brevoIdempotencyKey(key: string) {
  const bytes = createHash('sha256').update(key).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export class BrevoTransport extends MailTransport {
  constructor(private readonly apiKey: string) {
    super();
  }

  async send(message: MailMessage, { signal, idempotencyKey }: MailTransportSendOptions) {
    if (!message.to.length) throw new MailMessageError('to', 'is required by Brevo');
    if (message.attachments.length || message.replyTo.length > 1) {
      throw new MailMessageError('message', 'uses unsupported attachments or multiple reply-to addresses');
    }

    const headers = { ...message.headers };
    if (idempotencyKey) headers.idempotencyKey = brevoIdempotencyKey(idempotencyKey);

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      redirect: 'error',
      headers: {
        'api-key': this.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: brevoAddress(message.from),
        to: message.to.map(brevoAddress),
        ...(message.cc.length && { cc: message.cc.map(brevoAddress) }),
        ...(message.bcc.length && { bcc: message.bcc.map(brevoAddress) }),
        replyTo: message.replyTo[0] && brevoAddress(message.replyTo[0]),
        subject: message.subject,
        htmlContent: message.html,
        textContent: message.text,
        headers,
      }),
      signal,
    });
    const body = await response.json().catch(() => null) as {
      code?: string;
      messageId?: string;
    } | null;

    if (!response.ok && !(idempotencyKey && body?.code === 'duplicate_parameter')) {
      throw new MailProviderError({ provider: 'brevo', status: response.status });
    }

    return { accepted: message.envelope.to, providerMessageId: body?.messageId };
  }
}
