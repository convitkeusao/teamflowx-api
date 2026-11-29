export class TaskCommentAuthorResponseDto {
  id: string;

  fullName: string;

  avatarUrl: string | null;
}
export class TaskCommentResponseDto {
  id: string;

  taskId: string;

  content: string;

  author: TaskCommentAuthorResponseDto | null;

  createdAt: Date;

  updatedAt: Date;
}
export class TaskCommentPaginationMetaDto {
  page: number;

  limit: number;

  total: number;

  totalPages: number;
}
export class TaskCommentListResponseDto {
  items: TaskCommentResponseDto[];

  meta: TaskCommentPaginationMetaDto;
}
export class TaskCommentDeleteResponseDto {
  message: string;
}
