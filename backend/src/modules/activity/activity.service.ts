import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { BoardsService } from '../boards/boards.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ListActivitiesDto } from './dto/list-activities.dto.js';

const activitySelect = {
  id: true,
  boardId: true,
  board: { select: { id: true, name: true } },
  taskId: true,
  action: true,
  metadata: true,
  createdAt: true,
  actor: {
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
    },
  },
  task: {
    select: {
      id: true,
      title: true,
    },
  },
} satisfies Prisma.BoardActivitySelect;

@Injectable()
export class ActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boardsService: BoardsService,
  ) {}

  async findByProject(
    userId: string,
    projectId: string,
    query: ListActivitiesDto,
  ) {
    const membership = await this.prisma.membership.findUnique({
      where: { groupId_userId: { groupId: projectId, userId } },
      select: { id: true },
    });
    if (!membership)
      throw new ForbiddenException('Bạn không phải thành viên của dự án.');

    return this.paginate(
      {
        board: {
          groupId: projectId,
          group: { memberships: { some: { userId } } },
        },
        ...(query.action ? { action: query.action } : {}),
        ...(query.actorId ? { actorId: query.actorId } : {}),
        ...(query.taskId ? { taskId: query.taskId } : {}),
      },
      query,
    );
  }

  async findByBoard(userId: string, boardId: string, query: ListActivitiesDto) {
    await this.boardsService.findOne(userId, boardId);

    if (query.taskId) {
      const task = await this.prisma.task.findFirst({
        where: { id: query.taskId, column: { is: { boardId } } },
        select: { id: true },
      });
      if (!task) {
        throw new NotFoundException('Không tìm thấy task trong board này.');
      }
    }

    const where: Prisma.BoardActivityWhereInput = {
      boardId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.taskId ? { taskId: query.taskId } : {}),
    };
    return this.paginate(where, query);
  }

  async findByTask(userId: string, taskId: string, query: ListActivitiesDto) {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, column: { select: { boardId: true } } },
    });
    if (!task) {
      throw new NotFoundException('Không tìm thấy task.');
    }
    await this.boardsService.findOne(userId, task.column.boardId);

    const where: Prisma.BoardActivityWhereInput = {
      boardId: task.column.boardId,
      taskId,
      ...(query.action ? { action: query.action } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
    };
    return this.paginate(where, query);
  }

  private async paginate(
    where: Prisma.BoardActivityWhereInput,
    query: ListActivitiesDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.boardActivity.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: activitySelect,
      }),
      this.prisma.boardActivity.count({ where }),
    ]);

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
