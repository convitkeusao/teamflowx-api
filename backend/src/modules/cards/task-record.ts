import type { Prisma } from '../../generated/prisma/client.js';

export const taskSelect = {
  isCompleted: true,
  reviewPending: true,
  isBlocked: true,
  archivedAt: true,
  id: true,
  taskNumber: true,
  columnId: true,
  title: true,
  description: true,
  coverThumbnail: true,
  githubPullRequestUrl: true,
  priority: true,
  assigneeId: true,
  createdBy: true,
  position: true,
  dueDate: true,
  createdAt: true,
  updatedAt: true,
  assignee: {
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
    },
  },
  column: {
    select: {
      id: true,
      boardId: true,
      name: true,
      position: true,
    },
  },
  labels: {
    select: {
      label: {
        select: {
          id: true,
          name: true,
          color: true,
        },
      },
    },
  },
} satisfies Prisma.TaskSelect;

export type TaskWithLabels = Prisma.TaskGetPayload<{ select: typeof taskSelect }>;

export function toTaskResponse(task: TaskWithLabels) {
  const { labels, ...taskData } = task;
  return { ...taskData, labels: labels.map(({ label }) => label) };
}
