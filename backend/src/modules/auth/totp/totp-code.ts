import { ALPHABET } from './totp.constants.js';
import * as OTPAuth from 'otpauth';
import { createHash, randomInt } from 'node:crypto';
import {
  RECOVERY_CODE_COUNT,
  TOTP_ISSUER,
  TOTP_PERIOD,
  TOTP_WINDOW,
} from './totp.constants.js';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const normalizeRecovery = (v: string) => v.toLowerCase().replace(/[\s-]/g, '');

export function hashRecoveryCode(code: string) {
  return sha256(normalizeRecovery(code));
}

export function buildTotp(secretBase32: string, email: string) {
  return new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: email,
    algorithm: 'SHA1', // Google Authenticator chỉ hỗ trợ ổn định SHA1/6 số/30s
    digits: 6,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

/** Trả về time step khớp, hoặc null nếu mã sai. Cho phép lệch ±TOTP_WINDOW bước. */
export function matchTotpStep(
  secretBase32: string,
  code: string,
): number | null {
  const timestamp = Date.now();
  const delta = buildTotp(secretBase32, 'x').validate({
    token: code,
    window: TOTP_WINDOW,
    timestamp,
  });
  return delta === null
    ? null
    : Math.floor(timestamp / (TOTP_PERIOD * 1000)) + delta;
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const raw = Array.from(
      { length: 10 },
      () => ALPHABET[randomInt(ALPHABET.length)],
    ).join('');
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}
