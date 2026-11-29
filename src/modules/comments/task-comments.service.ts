import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ActivityAction, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BoardsService } from '../boards/boards.service.js';
import { withActivityTransaction } from '../activity/activity-transaction.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { REALTIME_EVENTS } from '../realtime/realtime.constants.js';
import { getTaskContext, rejectArchivedWrite } from '../cards/task-access.js';
import type { CreateTaskCommentDto } from '../cards/dto/create-task-comment.dto.js';
import type { ListTaskCommentsDto } from '../cards/dto/list-task-comments.dto.js';
import type { UpdateTaskCommentDto } from '../cards/dto/update-task-comment.dto.js';

const taskCommentSelect = {
  id: true,
  taskId: true,
  content: true,
  createdAt: true,
  updatedAt: true,
  author: {
    select: {
      id: true,
      fullName: true,
      avatarUrl: true,
    },
  },
} satisfies Prisma.TaskCommentSelect;

@Injectable()
export class TaskCommentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boardsService: BoardsService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async createComment(
    userId: string,
    taskId: string,
    dto: CreateTaskCommentDto,
  ) {
    const task = await getTaskContext(this.prisma, taskId, true);
    await this.boardsService.findOne(userId, task.column.boardId, 'write');

    const comment = await withActivityTransaction(this.prisma, async (tx, record) => {
      const comment = await tx.taskComment.create({
        data: {
          taskId,
          authorId: userId,
          content: dto.content.trim(),
        },
        select: taskCommentSelect,
      });
      record({
        boardId: task.column.boardId,
        taskId,
        action: ActivityAction.COMMENT_CREATED,
        metadata: { taskTitle: task.title, commentId: comment.id },
      });
      return comment;
    });
    void this.realtime?.emitWithActor(
      task.column.boardId,
      REALTIME_EVENTS.COMMENT_CREATED,
      { taskId, comment },
      userId,
    );
    return comment;
  }

  async findComments(
    userId: string,
    taskId: string,
    pagination: ListTaskCommentsDto,
  ) {
    const task = await getTaskContext(this.prisma, taskId);
    await this.boardsService.findOne(userId, task.column.boardId);

    const page = pagination.page ?? 1;
    const limit = pagination.limit ?? 20;
    const where = { taskId };
    const [items, total] = await Promise.all([
      this.prisma.taskComment.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: taskCommentSelect,
      }),
      this.prisma.taskComment.count({ where }),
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

  async updateComment(
    userId: string,
    commentId: string,
    dto: UpdateTaskCommentDto,
  ) {
    const comment = await this.getCommentContext(commentId);
    await this.boardsService.findOne(userId, comment.task.column.boardId, 'write');
    if (comment.task.archivedAt) rejectArchivedWrite();
    if (comment.authorId !== userId) {
      throw new ForbiddenException(
        'Bạn chỉ có thể chỉnh sửa bình luận của mình.',
      );
    }

    const updated = await this.prisma.taskComment.updateMany({
      where: { id: commentId, taskId: comment.taskId, authorId: userId },
      data: { content: dto.content.trim() },
    });
    if (updated.count !== 1) {
      throw new NotFoundException('Không tìm thấy bình luận.');
    }

    const updatedComment = await this.prisma.taskComment.findUnique({
      where: { id: commentId },
      select: taskCommentSelect,
    });
    if (!updatedComment) {
      throw new NotFoundException('Không tìm thấy bình luận.');
    }
    void this.realtime?.emitWithActor(
      comment.task.column.boardId,
      REALTIME_EVENTS.COMMENT_UPDATED,
      { taskId: comment.taskId, comment: updatedComment },
      userId,
    );
    return updatedComment;
  }

  async removeComment(userId: string, commentId: string) {
    const comment = await this.getCommentContext(commentId);
    await this.boardsService.findOne(userId, comment.task.column.boardId, 'write');
    if (comment.task.archivedAt) rejectArchivedWrite();
    if (comment.authorId !== userId) {
      throw new ForbiddenException('Bạn chỉ có thể xóa bình luận của mình.');
    }

    const result = await withActivityTransaction(this.prisma, async (tx, record) => {
      const deleted = await tx.taskComment.deleteMany({
        where: { id: commentId, taskId: comment.taskId, authorId: userId },
      });
      if (deleted.count !== 1) {
        throw new NotFoundException('Không tìm thấy bình luận.');
      }

      record({
        boardId: comment.task.column.boardId,
        taskId: comment.taskId,
        action: ActivityAction.COMMENT_DELETED,
        metadata: { taskTitle: comment.task.title, commentId },
      });
      return { message: 'Đã xóa bình luận.' };
    });
    void this.realtime?.emitWithActor(
      comment.task.column.boardId,
      REALTIME_EVENTS.COMMENT_DELETED,
      { taskId: comment.taskId, commentId },
      userId,
    );
    return result;
  }

  private async getCommentContext(commentId: string) {
    const comment = await this.prisma.taskComment.findUnique({
      where: { id: commentId },
      select: {
        id: true,
        taskId: true,
        authorId: true,
        task: {
          select: {
            archivedAt: true,
            title: true,
            column: { select: { boardId: true } },
          },
        },
      },
    });
    if (!comment) {
      throw new NotFoundException('Không tìm thấy bình luận.');
    }
    return comment;
  }
}
