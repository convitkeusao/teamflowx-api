import { ActivityAction } from '../../../generated/prisma/client.js';
export class ActivityActorResponseDto {
  id: string;

  fullName: string;

  avatarUrl: string | null;
}
export class ActivityTaskResponseDto {
  id: string;

  title: string;
}
export class ActivityResponseDto {
  id: string;

  boardId: string;

  board: { id: string; name: string };

  taskId: string | null;

  action: ActivityAction;

  metadata: Record<string, unknown> | null;

  actor: ActivityActorResponseDto | null;

  task: ActivityTaskResponseDto | null;

  createdAt: Date;
}
export class ActivityPaginationMetaDto {
  page: number;

  limit: number;

  total: number;

  totalPages: number;
}
export class ActivityListResponseDto {
  items: ActivityResponseDto[];

  meta: ActivityPaginationMetaDto;
}
