import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ActivityAction, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BoardsService } from '../boards/boards.service.js';
import { withActivityTransaction } from '../activity/activity-transaction.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { REALTIME_EVENTS } from '../realtime/realtime.constants.js';
import { getTaskBoardId, getTaskContext, rejectArchivedWrite } from '../cards/task-access.js';
import type { CreateChecklistItemDto } from '../cards/dto/create-checklist-item.dto.js';
import type { ReorderChecklistItemsDto } from '../cards/dto/reorder-checklist-items.dto.js';
import type { UpdateChecklistItemDto } from '../cards/dto/update-checklist-item.dto.js';

const checklistItemSelect = {
  id: true,
  taskId: true,
  content: true,
  isCompleted: true,
  position: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TaskChecklistItemSelect;

@Injectable()
export class TaskChecklistsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boardsService: BoardsService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async createChecklistItem(
    userId: string,
    taskId: string,
    dto: CreateChecklistItemDto,
  ) {
    const task = await getTaskContext(this.prisma, taskId, true);
    await this.boardsService.assertAccess(userId, task.column.boardId, 'write');

    const item = await withActivityTransaction(this.prisma, async (tx, record) => {
      const currentTask = await tx.task.findUnique({
        where: { id: taskId },
        select: { column: { select: { boardId: true } } },
      });
      if (!currentTask || currentTask.column.boardId !== task.column.boardId) {
        throw new NotFoundException('Không tìm thấy task.');
      }

      const currentPosition = await tx.taskChecklistItem.aggregate({
        where: { taskId },
        _max: { position: true },
      });

      const item = await tx.taskChecklistItem.create({
        data: {
          taskId,
          content: dto.content.trim(),
          position:
            currentPosition._max.position === null
              ? 0
              : currentPosition._max.position + 1,
        },
        select: checklistItemSelect,
      });
      record({
        boardId: task.column.boardId,
        taskId,
        action: ActivityAction.CHECKLIST_ITEM_CREATED,
        metadata: {
          taskTitle: task.title,
          itemId: item.id,
          content: item.content,
        },
      });
      return item;
    });
    void this.realtime?.emitWithActor(
      task.column.boardId,
      REALTIME_EVENTS.CHECKLIST_CREATED,
      { taskId, itemId: item.id, item },
      userId,
    );
    return item;
  }

  async findChecklistItems(userId: string, taskId: string) {
    const boardId = await getTaskBoardId(this.prisma, taskId);
    await this.boardsService.assertAccess(userId, boardId);

    const items = await this.prisma.taskChecklistItem.findMany({
      where: { taskId },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      select: checklistItemSelect,
    });

    return this.toChecklistResponse(items);
  }

  async updateChecklistItem(
    userId: string,
    itemId: string,
    dto: UpdateChecklistItemDto,
  ) {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException(
        'Cần cung cấp nội dung hoặc trạng thái checklist.',
      );
    }

    const item = await this.getChecklistItemContext(itemId);
    await this.boardsService.assertAccess(userId, item.task.column.boardId, 'write');
    if (item.task.archivedAt) rejectArchivedWrite();

    const data: Prisma.TaskChecklistItemUpdateManyMutationInput = {};
    const contentChanged =
      dto.content !== undefined && dto.content.trim() !== item.content;
    const completionChanged =
      dto.isCompleted !== undefined && dto.isCompleted !== item.isCompleted;
    if (contentChanged && dto.content !== undefined) {
      data.content = dto.content.trim();
    }
    if (completionChanged && dto.isCompleted !== undefined) {
      data.isCompleted = dto.isCompleted;
    }

    const updatedItem = await withActivityTransaction(this.prisma, async (tx, record) => {
      if (contentChanged || completionChanged) {
        const updated = await tx.taskChecklistItem.updateMany({
          where: { id: itemId, taskId: item.taskId },
          data,
        });
        if (updated.count !== 1) {
          throw new NotFoundException('Không tìm thấy checklist item.');
        }

        if (contentChanged && dto.content !== undefined) {
          record({
            boardId: item.task.column.boardId,
            taskId: item.taskId,
            action: ActivityAction.CHECKLIST_ITEM_UPDATED,
            metadata: {
              taskTitle: item.task.title,
              itemId,
              changes: {
                content: {
                  oldValue: item.content,
                  newValue: dto.content.trim(),
                },
              },
            },
          });
        }
        if (completionChanged && dto.isCompleted !== undefined) {
          record({
            boardId: item.task.column.boardId,
            taskId: item.taskId,
            action: ActivityAction.CHECKLIST_ITEM_COMPLETED,
            metadata: {
              taskTitle: item.task.title,
              itemId,
              oldValue: item.isCompleted,
              newValue: dto.isCompleted,
            },
          });
        }
      }

      const updatedItem = await tx.taskChecklistItem.findUnique({
        where: { id: itemId },
        select: checklistItemSelect,
      });
      if (!updatedItem) {
        throw new NotFoundException('Không tìm thấy checklist item.');
      }
      return updatedItem;
    });
    if (contentChanged || completionChanged) {
      void this.realtime?.emitWithActor(
        item.task.column.boardId,
        completionChanged
          ? REALTIME_EVENTS.CHECKLIST_COMPLETED
          : REALTIME_EVENTS.CHECKLIST_UPDATED,
        { taskId: item.taskId, itemId, item: updatedItem },
        userId,
      );
    }
    return updatedItem;
  }

  async removeChecklistItem(userId: string, itemId: string) {
    const item = await this.getChecklistItemContext(itemId);
    await this.boardsService.assertAccess(userId, item.task.column.boardId, 'write');
    if (item.task.archivedAt) rejectArchivedWrite();

    const result = await withActivityTransaction(this.prisma, async (tx, record) => {
      const deleted = await tx.taskChecklistItem.deleteMany({
        where: { id: itemId, taskId: item.taskId },
      });
      if (deleted.count !== 1) {
        throw new NotFoundException('Không tìm thấy checklist item.');
      }

      record({
        boardId: item.task.column.boardId,
        taskId: item.taskId,
        action: ActivityAction.CHECKLIST_ITEM_DELETED,
        metadata: {
          taskTitle: item.task.title,
          itemId,
          content: item.content,
        },
      });

      const remaining = await tx.taskChecklistItem.findMany({
        where: { taskId: item.taskId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: { id: true },
      });
      for (const [position, remainingItem] of remaining.entries()) {
        const updated = await tx.taskChecklistItem.updateMany({
          where: { id: remainingItem.id, taskId: item.taskId },
          data: { position },
        });
        if (updated.count !== 1) {
          throw new NotFoundException('Không tìm thấy checklist item.');
        }
      }

      return { message: 'Đã xóa checklist item.' };
    });
    void this.realtime?.emitWithActor(
      item.task.column.boardId,
      REALTIME_EVENTS.CHECKLIST_DELETED,
      { taskId: item.taskId, itemId },
      userId,
    );
    return result;
  }

  async reorderChecklistItems(
    userId: string,
    taskId: string,
    dto: ReorderChecklistItemsDto,
  ) {
    if (new Set(dto.itemIds).size !== dto.itemIds.length) {
      throw new BadRequestException(
        'Danh sách checklist không được chứa ID trùng lặp.',
      );
    }

    const task = await getTaskContext(this.prisma, taskId, true);
    await this.boardsService.assertAccess(userId, task.column.boardId, 'write');

    const reordered = await withActivityTransaction(this.prisma, async (tx, record) => {
      const currentTask = await tx.task.findUnique({
        where: { id: taskId },
        select: { column: { select: { boardId: true } } },
      });
      if (!currentTask || currentTask.column.boardId !== task.column.boardId) {
        throw new NotFoundException('Không tìm thấy task.');
      }

      const currentItems = await tx.taskChecklistItem.findMany({
        where: { taskId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: { id: true, position: true },
      });
      const currentIds = new Set(currentItems.map(({ id }) => id));
      if (
        dto.itemIds.length !== currentIds.size ||
        dto.itemIds.some((id) => !currentIds.has(id))
      ) {
        throw new BadRequestException(
          'Danh sách phải chứa đầy đủ checklist item thuộc task này.',
        );
      }

      const orderChanged = currentItems.some(
        ({ id }, position) => dto.itemIds[position] !== id,
      );
      if (orderChanged) {
        for (const [position, id] of dto.itemIds.entries()) {
          const current = currentItems.find((item) => item.id === id);
          if (current?.position !== position) {
            const updated = await tx.taskChecklistItem.updateMany({
              where: { id, taskId },
              data: { position },
            });
            if (updated.count !== 1) {
              throw new NotFoundException('Không tìm thấy checklist item.');
            }
          }
        }
      }

      if (orderChanged) {
        record({
          boardId: task.column.boardId,
          taskId,
          action: ActivityAction.CHECKLIST_REORDERED,
          metadata: {
            taskTitle: task.title,
            oldItemIds: currentItems.map(({ id }) => id),
            newItemIds: dto.itemIds,
          },
        });
      }

      const items = await tx.taskChecklistItem.findMany({
        where: { taskId },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
        select: checklistItemSelect,
      });
      return {
        response: this.toChecklistResponse(items),
        orderChanged,
      };
    });
    if (reordered.orderChanged) {
      void this.realtime?.emitWithActor(
        task.column.boardId,
        REALTIME_EVENTS.CHECKLIST_REORDERED,
        {
          taskId,
          items: reordered.response.items.map((item) => ({
            id: item.id,
            position: item.position,
          })),
        },
        userId,
      );
    }
    return reordered.response;
  }

  async getChecklistProgress(taskId: string) {
    const counts = await this.prisma.taskChecklistItem.groupBy({
      by: ['isCompleted'],
      where: { taskId },
      _count: { _all: true },
    });
    const totalItems = counts.reduce((total, row) => total + row._count._all, 0);
    const completedItems = counts.find((row) => row.isCompleted)?._count._all ?? 0;

    return {
      totalItems,
      completedItems,
      progress:
        totalItems === 0 ? 0 : Math.round((completedItems / totalItems) * 100),
    };
  }

  private async getChecklistItemContext(itemId: string) {
    const item = await this.prisma.taskChecklistItem.findUnique({
      where: { id: itemId },
      select: {
        id: true,
        taskId: true,
        content: true,
        isCompleted: true,
        task: {
          select: {
            archivedAt: true,
            title: true,
            column: { select: { boardId: true } },
          },
        },
      },
    });
    if (!item) {
      throw new NotFoundException('Không tìm thấy checklist item.');
    }
    return item;
  }

  private toChecklistResponse<T extends { isCompleted: boolean }>(items: T[]) {
    const totalItems = items.length;
    const completedItems = items.filter(
      ({ isCompleted }) => isCompleted,
    ).length;
    return {
      items,
      totalItems,
      completedItems,
      progress:
        totalItems === 0 ? 0 : Math.round((completedItems / totalItems) * 100),
    };
  }
}
