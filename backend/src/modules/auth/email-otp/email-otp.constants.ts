export const EMAIL_OTP_TTL_MS = 30 * 60 * 1000;
export const DELETION_OTP_TTL_MS = 5 * 60 * 1000;
export const EMAIL_OTP_RESEND_DELAY_MS = 60 * 1000;
export const EMAIL_OTP_MAX_ATTEMPTS = 5;
export const EMAIL_OTP_MAX_PER_HOUR = 5;
export const EMAIL_OTP_MAX_PER_IP_PER_HOUR = 20;
export const EMAIL_OTP_PATTERN = /^\d{6}$/;
export const MAX_DELIVERY_ATTEMPTS = 10;
export const INVALID_OTP_MESSAGE = 'Mã OTP không hợp lệ hoặc đã hết hạn.';
export const OTP_REQUEST_RESPONSE = {
  message: 'Nếu email hợp lệ, mã OTP sẽ được gửi đến email.',
};
