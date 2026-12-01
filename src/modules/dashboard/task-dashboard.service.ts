import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { taskSelect, toTaskResponse } from '../cards/task-record.js';
import type { ListMyTasksDto } from '../cards/dto/list-my-tasks.dto.js';
import { pageResponse, pageWindow } from '../../common/http/pagination.js';

@Injectable()
export class TaskDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async countDueSoon(userId: string) {
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const count = await this.prisma.task.count({
      where: {
        assigneeId: userId,
        archivedAt: null,
        isCompleted: false,
        dueDate: { gte: now, lte: tomorrow },
        column: { board: { group: { memberships: { some: { userId } } } } },
      },
    });
    return { count };
  }

  async findAssignedToUser(userId: string, { page, limit }: ListMyTasksDto) {
    const window = pageWindow(page, limit);
    const where: Prisma.TaskWhereInput = {
      assigneeId: userId,
      archivedAt: null,
      column: { board: { group: { memberships: { some: { userId } } } } },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.task.findMany({
        where,
        orderBy: [
          // All rows are active, so this only aligns the sort with the index.
          { archivedAt: 'asc' },
          { isCompleted: 'asc' },
          { dueDate: { sort: 'asc', nulls: 'last' } },
          { id: 'asc' },
        ],
        skip: window.skip,
        take: window.take,
        select: {
          ...taskSelect,
          column: {
            select: {
              ...taskSelect.column.select,
              board: { select: { name: true, group: { select: { id: true, name: true } } } },
            },
          },
        },
      }),
      this.prisma.task.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return pageResponse(
      items.map(({ column: { board, ...column }, ...task }) => ({
        ...toTaskResponse({ ...task, column }),
        project: board.group,
        boardName: board.name,
      })),
      window,
      total,
    );
  }
}
