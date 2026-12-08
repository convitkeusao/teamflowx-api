import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  ActivityAction,
  Prisma,
  TaskPriority,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { isPrismaError } from '../../prisma/prisma-error.js';
import { BoardsService } from '../boards/boards.service.js';
import { withActivityTransaction } from '../activity/activity-transaction.js';
import { pageResponse, pageWindow } from '../../common/http/pagination.js';
import { measurePerformance } from '../../common/http/request-performance.js';
import type { BoardWriteAccess } from '../../common/guards/project-roles.guard.js';
import { TaskCommentsService } from './comments/task-comments.service.js';
import { TaskChecklistsService } from './checklists/task-checklists.service.js';
import { TaskDashboardService } from './dashboard/task-dashboard.service.js';
import { taskSelect, toTaskResponse, type TaskWithLabels } from './task-record.js';
import { getTaskContext, rejectArchivedWrite } from './task-access.js';
import { insertCardAtPosition } from './card-position.util.js';
import { lockTaskOrder, writeTaskPositions, type TaskPositionChange } from './task-order.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { MoveTaskDto } from './dto/move-task.dto.js';
import { CreateChecklistItemDto } from './checklists/dto/create-checklist-item.dto.js';
import { ReorderChecklistItemsDto } from './checklists/dto/reorder-checklist-items.dto.js';
import { SetTaskLabelsDto } from './dto/set-task-labels.dto.js';
import { UpdateChecklistItemDto } from './checklists/dto/update-checklist-item.dto.js';
import { UpdateTaskDto } from './dto/update-task.dto.js';
import { CreateTaskCommentDto } from './comments/dto/create-task-comment.dto.js';
import { ListTaskCommentsDto } from './comments/dto/list-task-comments.dto.js';
import { UpdateTaskCommentDto } from './comments/dto/update-task-comment.dto.js';
import { ListBoardTasksDto } from './dto/list-board-tasks.dto.js';
import { ListMyTasksDto } from './dashboard/dto/list-my-tasks.dto.js';
import { ListArchivedTasksDto } from './dto/list-archived-tasks.dto.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import type { RealtimeActor } from '../realtime/realtime.types.js';
import { REALTIME_EVENTS } from '../realtime/realtime.constants.js';
import { parseGitHubPullRequest, readGitHubPullRequest } from './github-pull-request.js';

const { labels: _labels, ...newTaskSelect } = taskSelect;

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly boardsService: BoardsService,
    private readonly comments: TaskCommentsService,
    private readonly checklists: TaskChecklistsService,
    private readonly dashboard: TaskDashboardService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  async create(
    userId: string,
    boardId: string,
    dto: CreateTaskDto,
    access?: BoardWriteAccess,
    actor?: RealtimeActor,
  ) {
    const groupId = access?.boardId === boardId && access.userId === userId
      ? access.groupId
      : (await measurePerformance('task_board_access', () => this.boardsService.assertAccess(userId, boardId, 'write'))).groupId;
    const column = await measurePerformance('task_column', () => this.prisma.column.findUnique({
      where: { id: dto.columnId },
      select: { id: true, boardId: true },
    }));
    if (!column) {
      throw new NotFoundException('Không tìm thấy column.');
    }
    if (column.boardId !== boardId) {
      throw new BadRequestException('Column không thuộc board này.');
    }

    if (dto.assigneeId && dto.assigneeId.toLowerCase() !== userId.toLowerCase()) {
      const assigneeId = dto.assigneeId;
      await measurePerformance('task_assignee', () => this.requireGroupMember(groupId, assigneeId));
    }

    const { taskResponse, created } = await withActivityTransaction(this.prisma, async (tx, record) => {
      await measurePerformance('task_order_lock', () => lockTaskOrder(tx, [column.id]));
      const currentPosition = await measurePerformance('task_position', () => tx.task.aggregate({
        where: { columnId: dto.columnId, archivedAt: null },
        _max: { position: true },
      }));

      const task = await measurePerformance('task_insert', () => tx.task.create({
        data: {
          ...(dto.clientRequestId ? { id: dto.clientRequestId } : {}),
          columnId: dto.columnId,
          title: dto.title,
          description: dto.description,
          priority: dto.priority ?? TaskPriority.MEDIUM,
          assigneeId: dto.assigneeId ?? null,
          createdBy: userId,
          position:
            currentPosition._max.position === null
              ? 0
              : currentPosition._max.position + 1,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
        },
        select: newTaskSelect,
      }));
      record({
        boardId,
        taskId: task.id,
        action: ActivityAction.TASK_CREATED,
        metadata: {
          taskTitle: task.title,
          columnName: task.column.name,
          priority: task.priority,
        },
      });
      return { taskResponse: toTaskResponse({ ...task, labels: [] }), created: true };
    }).catch(async (error: unknown) => {
      if (!dto.clientRequestId || !isPrismaError(error, 'P2002')) {
        throw error;
      }
      const existing = await this.prisma.task.findFirst({
        where: { id: dto.clientRequestId, createdBy: userId, column: { boardId } },
        select: taskSelect,
      });
      if (!existing) throw new ConflictException('Không thể tạo công việc với mã yêu cầu này.');
      return { taskResponse: toTaskResponse(existing), created: false };
    });
    if (created) void this.realtime?.emitWithActor(
      boardId,
      REALTIME_EVENTS.TASK_CREATED,
      { taskId: taskResponse.id, task: taskResponse },
      actor ?? userId,
    );
    return taskResponse;
  }

  async findAllByBoard(
    userId: string,
    boardId: string,
    query: ListBoardTasksDto = new ListBoardTasksDto(),
  ) {
    const window = pageWindow(query.page, query.limit);
    const board = await this.boardsService.assertAccess(userId, boardId);
    const conditions: Prisma.TaskWhereInput[] = [
      { column: { is: { boardId } } },
      { archivedAt: null },
    ];

    if (query.assigneeId) {
      await this.requireGroupMember(board.groupId, query.assigneeId);
      conditions.push({ assigneeId: query.assigneeId });
    }

    if (query.labelId) {
      const label = await this.prisma.boardLabel.findUnique({
        where: { id: query.labelId },
        select: { boardId: true },
      });
      if (!label) {
        throw new NotFoundException('Không tìm thấy label.');
      }
      if (label.boardId !== boardId) {
        throw new BadRequestException('Label không thuộc board này.');
      }
      conditions.push({ labels: { some: { labelId: query.labelId } } });
    }

    if (query.columnId) {
      const column = await this.prisma.column.findUnique({
        where: { id: query.columnId },
        select: { boardId: true },
      });
      if (!column) {
        throw new NotFoundException('Không tìm thấy column.');
      }
      if (column.boardId !== boardId) {
        throw new BadRequestException('Column không thuộc board này.');
      }
      conditions.push({ columnId: query.columnId });
    }

    const search = query.search?.trim();
    if (search) {
      conditions.push({
        title: { contains: search, mode: 'insensitive' },
      });
    }
    if (query.priority) {
      conditions.push({ priority: query.priority });
    }

    const dueDateFrom = query.dueDateFrom
      ? this.parseDueDateBound(query.dueDateFrom)
      : undefined;
    const dueDateTo = query.dueDateTo
      ? this.parseDueDateBound(query.dueDateTo, true)
      : undefined;
    if (dueDateFrom && dueDateTo && dueDateFrom > dueDateTo) {
      throw new BadRequestException(
        'dueDateFrom phải nhỏ hơn hoặc bằng dueDateTo.',
      );
    }
    if (dueDateFrom || dueDateTo) {
      conditions.push({
        dueDate: {
          not: null,
          ...(dueDateFrom ? { gte: dueDateFrom } : {}),
          ...(dueDateTo ? { lte: dueDateTo } : {}),
        },
      });
    }

    const now = new Date();
    if (query.overdue === true) {
      conditions.push({ isCompleted: false, dueDate: { not: null, lt: now } });
    } else if (query.overdue === false) {
      conditions.push({
        OR: [{ isCompleted: true }, { dueDate: null }, { dueDate: { gte: now } }],
      });
    }

    const where: Prisma.TaskWhereInput = { AND: conditions };
    const columnsQuery = this.prisma.column.findMany({
      where: { boardId },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        boardId: true,
        name: true,
        position: true,
        status: true,
        dividers: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            columnId: true,
            afterTaskId: true,
            createdAt: true,
          },
        },
      },
    });

    const [columns, total, tasks] = await this.prisma.$transaction([
      columnsQuery,
      this.prisma.task.count({ where }),
      this.prisma.task.findMany({
        where,
        orderBy: [
          // On a single column, the NULL archive key matches the pagination index.
          ...(query.columnId
            ? [{ archivedAt: 'asc' as const }]
            : [{ column: { position: 'asc' as const } }, { columnId: 'asc' as const }]),
          { position: 'asc' },
          { id: 'asc' },
        ],
        skip: window.skip,
        take: window.take,
        select: taskSelect,
      }),
    ], { isolationLevel: 'RepeatableRead' });

    const tasksByColumn = new Map<string, TaskWithLabels[]>();
    for (const task of tasks) {
      const columnTasks = tasksByColumn.get(task.columnId) ?? [];
      columnTasks.push(task);
      tasksByColumn.set(task.columnId, columnTasks);
    }

    return pageResponse(
      columns.map((column) => ({
        ...column,
        tasks: (tasksByColumn.get(column.id) ?? []).map((task) =>
          toTaskResponse(task),
        ),
      })),
      window,
      total,
    );
  }

  async findArchivedByBoard(userId: string, boardId: string, { page, limit, search }: ListArchivedTasksDto) {
    const window = pageWindow(page, limit);
    await this.boardsService.assertAccess(userId, boardId);
    const query = search?.trim();
    const reference = query?.match(/^r\s*-?\s*(\d+)$/i);
    const number = reference ? Number(reference[1]) : 0;
    const where: Prisma.TaskWhereInput = {
      column: { boardId },
      archivedAt: { not: null },
      ...(query && { OR: [
        { title: { contains: query, mode: 'insensitive' } },
        ...(number > 0 && number <= 2147483647 ? [{ taskNumber: number }] : []),
      ] }),
    };
    const [total, tasks] = await this.prisma.$transaction([
      this.prisma.task.count({ where }),
      this.prisma.task.findMany({
        where, orderBy: [{ archivedAt: 'desc' }, { id: 'asc' }],
        skip: window.skip, take: window.take, select: taskSelect,
      }),
    ], { isolationLevel: 'RepeatableRead' });
    return pageResponse(tasks.map(toTaskResponse), window, total);
  }

  countDueSoon(userId: string) {
    return this.dashboard.countDueSoon(userId);
  }

  findAssignedToUser(userId: string, query: ListMyTasksDto) {
    return this.dashboard.findAssignedToUser(userId, query);
  }

  async findGitHubPullRequest(userId: string, taskId: string) {
    const task = await getTaskContext(this.prisma, taskId);
    await this.boardsService.assertAccess(userId, task.column.boardId);
    return task.githubPullRequestUrl ? readGitHubPullRequest(task.githubPullRequestUrl) : null;
  }

  async findOne(userId: string, taskId: string) {
    const task = await this.prisma.task.findUnique({
      where: { id: taskId },
      select: { ...taskSelect, cover: true },
    });
    if (!task) {
      throw new NotFoundException('Không tìm thấy task.');
    }

    await this.boardsService.assertAccess(userId, task.column.boardId);
    const { cover, ...detail } = task;
    return {
      ...toTaskResponse(detail),
      cover: cover ?? null,
      checklistProgress: await this.checklists.getChecklistProgress(taskId),
    };
  }

  async setCover(userId: string, taskId: string, cover: string | null, thumbnail?: string) {
    const task = await getTaskContext(this.prisma, taskId, true);
    const { boardId } = task.column;
    await this.boardsService.assertAccess(userId, boardId, 'write');

    await withActivityTransaction(this.prisma, async (tx, record) => {
      const updated = await tx.task.updateMany({
        where: { id: taskId, column: { boardId } },
        data: { cover, coverThumbnail: cover?.startsWith('data:image/jpeg;base64,') ? thumbnail ?? cover : cover },
      });
      if (updated.count !== 1) throw new NotFoundException('Không tìm thấy công việc.');
      record({ boardId, taskId, action: ActivityAction.TASK_UPDATED, metadata: { taskTitle: task.title, coverChanged: true } });
    });
    void this.realtime?.emitWithActor(
      boardId,
      REALTIME_EVENTS.TASK_UPDATED,
      { taskId },
      userId,
    );
    return { cover };
  }

  createComment(
    userId: string,
    taskId: string,
    dto: CreateTaskCommentDto,
  ) {
    return this.comments.createComment(userId, taskId, dto);
  }

  findComments(
    userId: string,
    taskId: string,
    pagination: ListTaskCommentsDto,
  ) {
    return this.comments.findComments(userId, taskId, pagination);
  }

  updateComment(
    userId: string,
    commentId: string,
    dto: UpdateTaskCommentDto,
  ) {
    return this.comments.updateComment(userId, commentId, dto);
  }

  removeComment(userId: string, commentId: string) {
    return this.comments.removeComment(userId, commentId);
  }

  async update(userId: string, taskId: string, dto: UpdateTaskDto, actor?: RealtimeActor) {
    if (Object.keys(dto).length === 0) {
      throw new BadRequestException('Cần cung cấp thông tin cần cập nhật.');
    }

    const task = await getTaskContext(this.prisma, taskId, true);
    const board = await this.boardsService.assertAccess(userId, task.column.boardId, dto.reviewAction ? 'manage' : 'write');
    if (dto.reviewAction) {
      if (dto.isCompleted !== undefined) {
        throw new BadRequestException('Hãy gửi quyết định duyệt riêng.');
      }
      if (!task.reviewPending) {
        throw new ConflictException('Công việc này không còn chờ duyệt.');
      }
    }
    if (dto.assigneeId && dto.assigneeId.toLowerCase() !== userId.toLowerCase()) {
      await this.requireGroupMember(board.groupId, dto.assigneeId);
    }

    const data: Prisma.TaskUncheckedUpdateManyInput = {};
    const changes: Record<
      string,
      {
        oldValue: string | number | boolean | null;
        newValue: string | number | boolean | null;
      }
    > = {};
    if (dto.title !== undefined) {
      data.title = dto.title;
      if (dto.title !== task.title) {
        changes.title = { oldValue: task.title, newValue: dto.title };
      }
    }
    if (dto.description !== undefined) {
      data.description = dto.description;
      if (dto.description !== task.description) {
        changes.description = {
          oldValue: task.description,
          newValue: dto.description,
        };
      }
    }
    if (dto.priority !== undefined) {
      data.priority = dto.priority;
      if (dto.priority !== task.priority) {
        changes.priority = { oldValue: task.priority, newValue: dto.priority };
      }
    }
    if (dto.githubPullRequestUrl !== undefined) {
      const url = dto.githubPullRequestUrl === null ? null : parseGitHubPullRequest(dto.githubPullRequestUrl).url;
      const current = task.githubPullRequestUrl ?? null;
      if (url !== current) {
        data.githubPullRequestUrl = url;
        changes.githubPullRequestUrl = { oldValue: current, newValue: url };
      }
    }
    if (dto.isBlocked !== undefined && dto.isBlocked !== task.isBlocked) {
      data.isBlocked = dto.isBlocked;
      changes.isBlocked = { oldValue: task.isBlocked, newValue: dto.isBlocked };
    }
    if (dto.assigneeId !== undefined) {
      data.assigneeId = dto.assigneeId;
      if (dto.assigneeId !== task.assigneeId) {
        changes.assigneeId = {
          oldValue: task.assigneeId,
          newValue: dto.assigneeId,
        };
      }
    }
    if (dto.dueDate !== undefined) {
      const newDueDate = dto.dueDate === null ? null : new Date(dto.dueDate);
      data.dueDate = newDueDate;
      if (newDueDate?.getTime() !== task.dueDate?.getTime()) {
        changes.dueDate = {
          oldValue: task.dueDate?.toISOString() ?? null,
          newValue: newDueDate?.toISOString() ?? null,
        };
      }
    }

    const assigneeChanged = changes.assigneeId !== undefined;
    const updatedTask = await withActivityTransaction(this.prisma, async (tx, record) => {
      const wasPending = task.reviewPending ?? false;
      let pending = wasPending;
      let completed = task.isCompleted;
      if (dto.reviewAction) {
        pending = false;
        completed = dto.reviewAction === 'approve';
      } else if (dto.isCompleted !== undefined && dto.isCompleted !== completed && !wasPending) {
        if (dto.isCompleted) {
          const project = await tx.group.findUniqueOrThrow({
            where: { id: board.groupId },
            select: { requireTaskReview: true },
          });
          pending = project.requireTaskReview;
        }
        completed = dto.isCompleted && !pending;
      }
      if (pending !== wasPending) {
        data.reviewPending = pending;
        changes.reviewPending = { oldValue: wasPending, newValue: pending };
      }
      if (completed !== task.isCompleted) {
        data.isCompleted = completed;
        changes.isCompleted = { oldValue: task.isCompleted, newValue: completed };
      }

      if (Object.keys(changes).length > 0) {
        const updated = await tx.task.updateMany({
          where: {
            id: taskId, columnId: task.columnId, archivedAt: null,
            ...(data.isCompleted !== undefined || data.reviewPending !== undefined
              ? { isCompleted: task.isCompleted, reviewPending: wasPending }
              : {}),
          },
          data,
        });
        if (updated.count !== 1) {
          if (data.isCompleted !== undefined || data.reviewPending !== undefined) {
            throw new ConflictException('Trạng thái công việc đã thay đổi. Vui lòng tải lại.');
          }
          throw new NotFoundException('Không tìm thấy task.');
        }

        record({
          boardId: task.column.boardId,
          taskId,
          action: ActivityAction.TASK_UPDATED,
          metadata: {
            taskTitle: dto.title ?? task.title,
            changes,
            ...(dto.reviewAction || pending !== wasPending
              ? { reviewAction: dto.reviewAction ?? 'submitted' }
              : {}),
          },
        });
      }

      const updatedTask = await tx.task.findUnique({
        where: { id: taskId },
        select: taskSelect,
      });
      if (!updatedTask) {
        throw new NotFoundException('Không tìm thấy task.');
      }
      if (assigneeChanged) {
        const assignee = updatedTask.assignee;
        record({
          boardId: task.column.boardId,
          taskId,
          action: ActivityAction.TASK_ASSIGNED,
          metadata: {
            taskTitle: updatedTask.title,
            oldAssignee: task.assignee,
            newAssignee: assignee ? { id: assignee.id, fullName: assignee.fullName } : null,
          },
        });
      }
      return toTaskResponse(updatedTask);
    });
    if (Object.keys(changes).length > 0) {
      void this.realtime?.emitWithActor(
        task.column.boardId,
        REALTIME_EVENTS.TASK_UPDATED,
        {
          taskId,
          task: updatedTask,
        },
        actor ?? userId,
      );
    }
    return updatedTask;
  }

  async move(userId: string, taskId: string, dto: MoveTaskDto) {
    const taskContext = await getTaskContext(this.prisma, taskId, true);
    await this.boardsService.assertAccess(userId, taskContext.column.boardId, 'write');

    const { movedTask, fromColumnId, oldPosition } = await withActivityTransaction(this.prisma, async (tx, record) => {
      const destinationColumn = await tx.column.findUnique({
        where: { id: dto.destinationColumnId },
        select: { id: true, boardId: true, name: true },
      });
      if (!destinationColumn) {
        throw new NotFoundException('Không tìm thấy column đích.');
      }
      if (destinationColumn.boardId !== taskContext.column.boardId) {
        throw new BadRequestException('Không thể chuyển task sang board khác.');
      }
      await lockTaskOrder(tx, [taskContext.columnId, destinationColumn.id]);
      const task = await tx.task.findUnique({
        where: { id: taskId },
        select: {
          id: true,
          columnId: true,
          title: true,
          position: true,
          archivedAt: true,
          column: { select: { boardId: true, name: true } },
        },
      });
      if (!task) {
        throw new NotFoundException('Không tìm thấy task.');
      }
      if (task.column.boardId !== taskContext.column.boardId) {
        throw new NotFoundException('Không tìm thấy task trong board này.');
      }
      if (task.columnId !== taskContext.columnId) {
        throw new ConflictException('Task đã chuyển cột. Hãy tải lại và thử lại.');
      }
      if (task.archivedAt) rejectArchivedWrite();

      const sameColumn = task.columnId === destinationColumn.id;
      const activeTasks = await tx.task.findMany({
        where: { columnId: { in: sameColumn ? [task.columnId] : [task.columnId, destinationColumn.id] }, archivedAt: null },
        orderBy: [{ columnId: 'asc' }, { archivedAt: 'asc' }, { position: 'asc' }, { id: 'asc' }],
        select: { id: true, columnId: true, position: true },
      });
      const sourceTasks = activeTasks.filter(({ columnId }) => columnId === task.columnId);
      if (!sourceTasks.some(({ id }) => id === taskId)) {
        throw new NotFoundException('Không tìm thấy task trong column nguồn.');
      }

      const remainingSource = sourceTasks.filter(({ id }) => id !== taskId);
      const destinationTasks = sameColumn ? remainingSource : activeTasks.filter(({ columnId }) => columnId === destinationColumn.id);
      const { order, position: targetPosition } = insertCardAtPosition(
        destinationTasks, taskId, dto.position,
      );
      const previousPositions = new Map(destinationTasks.map(({ id, position }) => [id, position]));
      if (sameColumn) previousPositions.set(taskId, task.position);
      const changes: TaskPositionChange[] = [];
      if (!sameColumn) {
        for (const [position, item] of remainingSource.entries()) {
          if (item.position === position) continue;
          changes.push({ id: item.id, fromColumnId: task.columnId, columnId: task.columnId, position });
        }
      }
      for (const [position, id] of order.entries()) {
        if (previousPositions.get(id) === position) continue;
        changes.push({
          id,
          fromColumnId: id === taskId ? task.columnId : destinationColumn.id,
          columnId: destinationColumn.id,
          position,
        });
      }
      if (changes.length && await writeTaskPositions(tx, changes) !== changes.length) {
        throw new ConflictException('Task đã thay đổi. Hãy tải lại và thử lại.');
      }

      if (task.columnId !== destinationColumn.id) {
        record({
          boardId: task.column.boardId,
          taskId,
          action: ActivityAction.TASK_MOVED,
          metadata: {
            taskTitle: task.title,
            fromColumn: task.column.name,
            toColumn: destinationColumn.name,
            fromPosition: task.position,
            toPosition: targetPosition,
          },
        });
      } else if (task.position !== targetPosition) {
        record({
          boardId: task.column.boardId,
          taskId,
          action: ActivityAction.TASK_REORDERED,
          metadata: {
            taskTitle: task.title,
            columnName: task.column.name,
            oldPosition: task.position,
            newPosition: targetPosition,
          },
        });
      }

      const updatedTask = await tx.task.findUnique({
        where: { id: taskId },
        select: taskSelect,
      });
      if (!updatedTask) {
        throw new NotFoundException('Không tìm thấy task sau khi di chuyển.');
      }
      return { movedTask: toTaskResponse(updatedTask), fromColumnId: task.columnId, oldPosition: task.position };
    });
    if (
      movedTask.columnId !== fromColumnId ||
      movedTask.position !== oldPosition
    ) {
      void this.realtime?.emitWithActor(
        taskContext.column.boardId,
        movedTask.columnId === fromColumnId
          ? REALTIME_EVENTS.TASK_REORDERED
          : REALTIME_EVENTS.TASK_MOVED,
        movedTask.columnId === fromColumnId
          ? {
              taskId,
              columnId: movedTask.columnId,
              oldPosition,
              newPosition: movedTask.position,
            }
          : {
              taskId,
              fromColumnId,
              toColumnId: movedTask.columnId,
              oldPosition,
              newPosition: movedTask.position,
              task: movedTask,
            },
        userId,
      );
    }
    return movedTask;
  }

  async setLabels(userId: string, taskId: string, dto: SetTaskLabelsDto) {
    if (new Set(dto.labelIds).size !== dto.labelIds.length) {
      throw new BadRequestException(
        'Danh sách label không được chứa ID trùng lặp.',
      );
    }

    const task = await getTaskContext(this.prisma, taskId, true);
    await this.boardsService.assertAccess(userId, task.column.boardId, 'write');
    let addedLabels: Array<{ id: string; name: string }> = [];
    let removedLabels: Array<{ labelId: string; label: { name: string } }> = [];

    const updatedTask = await withActivityTransaction(this.prisma, async (tx, record) => {
      const currentTask = await tx.task.findUnique({
        where: { id: taskId },
        select: {
          title: true,
          column: { select: { boardId: true } },
          labels: {
            select: {
              labelId: true,
              label: { select: { name: true } },
            },
          },
        },
      });
      if (!currentTask || currentTask.column.boardId !== task.column.boardId) {
        throw new NotFoundException('Không tìm thấy task.');
      }

      const labels =
        dto.labelIds.length === 0
          ? []
          : await tx.boardLabel.findMany({
              where: { id: { in: dto.labelIds } },
              select: { id: true, boardId: true, name: true },
            });
      if (labels.length !== dto.labelIds.length) {
        throw new NotFoundException('Không tìm thấy một hoặc nhiều label.');
      }
      if (labels.some((label) => label.boardId !== task.column.boardId)) {
        throw new BadRequestException(
          'Tất cả label phải thuộc cùng board với task.',
        );
      }

      const currentLabelIds = new Set(
        currentTask.labels.map(({ labelId }) => labelId),
      );
      const nextLabelIds = new Set(dto.labelIds);
      removedLabels = currentTask.labels.filter(
        ({ labelId }) => !nextLabelIds.has(labelId),
      );
      addedLabels = labels.filter(({ id }) => !currentLabelIds.has(id));

      if (removedLabels.length > 0) {
        await tx.taskLabel.deleteMany({
          where: {
            taskId,
            labelId: { in: removedLabels.map(({ labelId }) => labelId) },
          },
        });
      }
      if (addedLabels.length > 0) {
        await tx.taskLabel.createMany({
          data: addedLabels.map(({ id }) => ({ taskId, labelId: id })),
        });
      }

      for (const { labelId, label } of removedLabels) {
        record({
          boardId: task.column.boardId,
          taskId,
          action: ActivityAction.LABEL_REMOVED,
          metadata: {
            taskTitle: currentTask.title,
            labelId,
            labelName: label.name,
          },
        });
      }
      for (const label of addedLabels) {
        record({
          boardId: task.column.boardId,
          taskId,
          action: ActivityAction.LABEL_ADDED,
          metadata: {
            taskTitle: currentTask.title,
            labelId: label.id,
            labelName: label.name,
          },
        });
      }

      const updatedTask = await tx.task.findUnique({
        where: { id: taskId },
        select: taskSelect,
      });
      if (!updatedTask) {
        throw new NotFoundException('Không tìm thấy task.');
      }
      return toTaskResponse(updatedTask);
    });
    for (const label of removedLabels) {
      void this.realtime?.emitWithActor(
        task.column.boardId,
        REALTIME_EVENTS.TASK_LABEL_REMOVED,
        {
          taskId,
          labelId: label.labelId,
          label: { id: label.labelId, name: label.label.name },
        },
        userId,
      );
    }
    for (const label of addedLabels) {
      void this.realtime?.emitWithActor(
        task.column.boardId,
        REALTIME_EVENTS.TASK_LABEL_ADDED,
        { taskId, labelId: label.id, label },
        userId,
      );
    }
    return updatedTask;
  }

  async removeLabel(userId: string, taskId: string, labelId: string) {
    const task = await getTaskContext(this.prisma, taskId, true);
    await this.boardsService.assertAccess(userId, task.column.boardId, 'write');

    const label = await this.prisma.boardLabel.findUnique({
      where: { id: labelId },
      select: { id: true, boardId: true, name: true, color: true },
    });
    if (!label) {
      throw new NotFoundException('Không tìm thấy label.');
    }
    if (label.boardId !== task.column.boardId) {
      throw new BadRequestException('Label không thuộc cùng board với task.');
    }

    const result = await withActivityTransaction(this.prisma, async (tx, record) => {
      const removed = await tx.taskLabel.deleteMany({
        where: { taskId, labelId },
      });
      if (removed.count !== 1) {
        throw new NotFoundException('Label chưa được gán cho task này.');
      }

      record({
        boardId: task.column.boardId,
        taskId,
        action: ActivityAction.LABEL_REMOVED,
        metadata: {
          taskTitle: task.title,
          labelId,
          labelName: label.name,
        },
      });
      return { message: 'Đã xóa label khỏi task.' };
    });
    void this.realtime?.emitWithActor(
      task.column.boardId,
      REALTIME_EVENTS.TASK_LABEL_REMOVED,
      {
        taskId,
        labelId,
        label: { id: label.id, name: label.name, color: label.color },
      },
      userId,
    );
    return result;
  }

  createChecklistItem(
    userId: string,
    taskId: string,
    dto: CreateChecklistItemDto,
  ) {
    return this.checklists.createChecklistItem(userId, taskId, dto);
  }

  findChecklistItems(userId: string, taskId: string) {
    return this.checklists.findChecklistItems(userId, taskId);
  }

  updateChecklistItem(
    userId: string,
    itemId: string,
    dto: UpdateChecklistItemDto,
  ) {
    return this.checklists.updateChecklistItem(userId, itemId, dto);
  }

  removeChecklistItem(userId: string, itemId: string) {
    return this.checklists.removeChecklistItem(userId, itemId);
  }

  reorderChecklistItems(
    userId: string,
    taskId: string,
    dto: ReorderChecklistItemsDto,
  ) {
    return this.checklists.reorderChecklistItems(userId, taskId, dto);
  }

  async setArchived(userId: string, taskId: string, archive: boolean) {
    const task = await getTaskContext(this.prisma, taskId);
    await this.boardsService.assertAccess(userId, task.column.boardId, 'write');
    if (Boolean(task.archivedAt) === archive) return { archivedAt: task.archivedAt };

    const archivedAt = archive ? new Date() : null;
    await withActivityTransaction(this.prisma, async (tx, record) => {
      await lockTaskOrder(tx, [task.columnId]);
      const position = archive ? undefined : (await tx.task.aggregate({
        where: { columnId: task.columnId, archivedAt: null },
        _max: { position: true },
      }))._max.position;
      const result = await tx.task.updateMany({
        where: { id: taskId, columnId: task.columnId, archivedAt: task.archivedAt },
        data: { archivedAt, ...(position !== undefined ? { position: (position ?? -1) + 1 } : {}) },
      });
      if (result.count !== 1) throw new ConflictException('Task đã thay đổi. Hãy tải lại và thử lại.');
      record({
        boardId: task.column.boardId,
        taskId,
        action: archive ? ActivityAction.TASK_ARCHIVED : ActivityAction.TASK_RESTORED,
        metadata: { taskTitle: task.title, columnName: task.column.name },
      });
    });
    void this.realtime?.emitWithActor(
      task.column.boardId,
      archive ? REALTIME_EVENTS.TASK_ARCHIVED : REALTIME_EVENTS.TASK_RESTORED,
      { taskId, columnId: task.columnId },
      userId,
    );
    return { archivedAt };
  }

  async remove(userId: string, taskId: string) {
    const task = await getTaskContext(this.prisma, taskId);
    await this.boardsService.assertAccess(userId, task.column.boardId, 'manage');
    if (!task.archivedAt) throw new ConflictException('Hãy lưu trữ task trước khi xóa vĩnh viễn.');

    const result = await withActivityTransaction(this.prisma, async (tx, record) => {
      record({
        boardId: task.column.boardId,
        taskId,
        action: ActivityAction.TASK_DELETED,
        metadata: {
          taskTitle: task.title,
          columnName: task.column.name,
          priority: task.priority,
          position: task.position,
        },
      });

      const deleted = await tx.task.deleteMany({
        where: { id: taskId, columnId: task.columnId, archivedAt: task.archivedAt },
      });
      if (deleted.count !== 1) {
        throw new NotFoundException('Không tìm thấy task.');
      }

      return { message: 'Đã xóa task.' };
    });
    void this.realtime?.emitWithActor(
      task.column.boardId,
      REALTIME_EVENTS.TASK_DELETED,
      {
        taskId,
        columnId: task.columnId,
        taskTitle: task.title,
      },
      userId,
    );
    return result;
  }

  private async requireGroupMember(groupId: string, userId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: { groupId_userId: { groupId, userId } },
      select: { userId: true },
    });
    if (!membership) {
      throw new BadRequestException(
        'Người được giao task không phải thành viên của project.',
      );
    }
  }

  private parseDueDateBound(value: string, endOfDay = false) {
    const date = new Date(value);
    if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      date.setUTCHours(23, 59, 59, 999);
    }
    return date;
  }

}
