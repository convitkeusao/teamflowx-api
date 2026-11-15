import { createHmac, timingSafeEqual } from 'node:crypto';

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashEmailOtp(
  pepper: string,
  email: string,
  code: string,
): string {
  return createHmac('sha256', pepper).update(`${email}:${code}`).digest('hex');
}

export function equalOtpHashes(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}
