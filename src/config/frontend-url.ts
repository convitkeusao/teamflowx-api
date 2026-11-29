import type { ConfigService } from '@nestjs/config';

// FRONTEND_URL có thể chứa nhiều origin phân cách bằng dấu phẩy; lấy origin đầu tiên.
export function resolveFrontendUrl(configService: ConfigService): string {
  const raw =
    configService.get<string>('FRONTEND_URL') ?? 'http://localhost:5173';
  const first = raw
    .split(',')
    .map((value) => value.trim())
    .find(Boolean);

  return first ?? 'http://localhost:5173';
}
