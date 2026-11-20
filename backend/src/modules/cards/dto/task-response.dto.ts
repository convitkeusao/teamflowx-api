import { TaskPriority } from '../../../generated/prisma/client.js';
export class TaskLabelResponseDto {
  id: string;

  name: string;

  color: string;
}
export class TaskChecklistProgressResponseDto {
  totalItems: number;

  completedItems: number;

  progress: number;
}
export class TaskChecklistItemResponseDto {
  id: string;

  taskId: string;

  content: string;

  isCompleted: boolean;


  position: number;

  createdAt: Date;

  updatedAt: Date;
}
export class TaskChecklistResponseDto {
  items: TaskChecklistItemResponseDto[];

  totalItems: number;

  completedItems: number;

  progress: number;
}
export class TaskAssigneeResponseDto {
  id: string;

  fullName: string;

  avatarUrl: string | null;
}
export class TaskColumnResponseDto {
  id: string;

  boardId: string;

  name: string;

  position: number;
}
export class TaskResponseDto {
  id: string;

  isBlocked: boolean;

  archivedAt: Date | null;

  taskNumber: number;

  columnId: string;

  title: string;

  description: string | null;

  cover?: string | null;

  coverThumbnail: string | null;

  githubPullRequestUrl: string | null;

  priority: TaskPriority;

  isCompleted: boolean;

  reviewPending: boolean;

  assigneeId: string | null;

  createdBy: string;

  position: number;

  dueDate: Date | null;

  createdAt: Date;

  updatedAt: Date;

  assignee: TaskAssigneeResponseDto | null;

  column: TaskColumnResponseDto;

  labels: TaskLabelResponseDto[];

  checklistProgress?: TaskChecklistProgressResponseDto;
}
export class BoardTasksColumnResponseDto {
  id: string;

  boardId: string;

  name: string;

  position: number;

  tasks: TaskResponseDto[];
}
export class BoardTasksPaginationMetaDto {
  page: number;

  limit: number;

  total: number;

  totalPages: number;
}
export class BoardTasksListResponseDto {
  items: BoardTasksColumnResponseDto[];

  meta: BoardTasksPaginationMetaDto;
}
export class TaskDeleteResponseDto {
  message: string;
}
export class TaskLabelDeleteResponseDto {
  message: string;
}
export class TaskChecklistDeleteResponseDto {
  message: string;
}
