import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service.js';

export async function getTaskBoardId(prisma: PrismaService, taskId: string) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: { column: { select: { boardId: true } } },
  });
  if (!task) throw new NotFoundException('Không tìm thấy task.');
  return task.column.boardId;
}

export async function getTaskContext(prisma: PrismaService, taskId: string, writable = false) {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      isCompleted: true,
      reviewPending: true,
      isBlocked: true,
      archivedAt: true,
      id: true,
      columnId: true,
      title: true,
      description: true,
      githubPullRequestUrl: true,
      priority: true,
      assigneeId: true,
      position: true,
      dueDate: true,
      assignee: { select: { id: true, fullName: true } },
      column: {
        select: { boardId: true, name: true, position: true },
      },
    },
  });
  if (!task) {
    throw new NotFoundException('Không tìm thấy task.');
  }
  if (writable && task.archivedAt) rejectArchivedWrite();
  return task;
}

export function rejectArchivedWrite(): never {
  throw new ConflictException('Hãy khôi phục task trước khi chỉnh sửa.');
}
