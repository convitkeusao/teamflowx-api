import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

@Injectable()
export class SecretCipher {
  private readonly key: Buffer;

  constructor(private readonly configService: ConfigService) {
    const encryptionKey = this.configService.get<string>('TOTP_ENCRYPTION_KEY');

    if (!encryptionKey) {
      throw new Error('TOTP_ENCRYPTION_KEY chưa được cấu hình.');
    }

    this.key = Buffer.from(encryptionKey, 'base64');

    if (this.key.length !== 32) {
      throw new Error('TOTP_ENCRYPTION_KEY phải có độ dài 32 bytes.');
    }
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);

    const cipher = createCipheriv('aes-256-gcm', this.key, iv);

    const encrypted = Buffer.concat([
      cipher.update(plain, 'utf8'),
      cipher.final(),
    ]);

    const authTag = cipher.getAuthTag();

    return [
      iv.toString('base64'),
      authTag.toString('base64'),
      encrypted.toString('base64'),
    ].join('.');
  }

  decrypt(payload: string): string {
    const [ivPart, tagPart, encryptedPart] = payload.split('.');

    if (!ivPart || !tagPart || encryptedPart === undefined) {
      throw new Error('Encrypted payload không hợp lệ.');
    }

    const iv = Buffer.from(ivPart, 'base64');
    const authTag = Buffer.from(tagPart, 'base64');
    const encrypted = Buffer.from(encryptedPart, 'base64');

    if (iv.length !== 12 || authTag.length !== 16) {
      throw new Error('Encrypted payload không hợp lệ.');
    }

    const decipher = createDecipheriv('aes-256-gcm', this.key, iv);

    decipher.setAuthTag(authTag);

    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString('utf8');
  }
}
