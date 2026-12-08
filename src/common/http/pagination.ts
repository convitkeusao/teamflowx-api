import { BadRequestException } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PageNumberDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;
}

export class PaginationDto extends PageNumberDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export function pageWindow(page = 1, limit = 20) {
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip) || skip < 0 || skip > 2_147_483_647) {
    throw new BadRequestException('Trang yêu cầu vượt quá phạm vi phân trang.');
  }
  return { page, limit, skip, take: limit };
}

type PageWindow = ReturnType<typeof pageWindow>;

export interface PaginatedResponse<T> {
  items: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export function pageResponse<T>(items: T[], window: PageWindow, total: number): PaginatedResponse<T> {
  const { page, limit } = window;
  return { items, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function readPage<T>(
  window: PageWindow,
  load: () => Promise<T[]>,
  count: () => Promise<number>,
): Promise<PaginatedResponse<T>> {
  const items = await load();
  const isKnownLastPage = items.length < window.limit && (window.page === 1 || items.length > 0);
  const total = isKnownLastPage ? window.skip + items.length : await count();
  return pageResponse(items, window, total);
}
