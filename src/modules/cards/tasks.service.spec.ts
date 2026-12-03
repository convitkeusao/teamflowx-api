import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BadRequestException,
  ConflictException,
  type ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ActivityAction, Prisma, TaskPriority } from '../../generated/prisma/client.js';
import { defer, firstValueFrom } from 'rxjs';
import { ActivityInterceptor } from '../../common/interceptors/activity-log.interceptor.js';
import { activityWriter } from '../activity/activity-transaction.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BoardsService } from '../boards/boards.service.js';
import { TasksService } from './tasks.service.js';
import { TaskCommentsService } from '../comments/task-comments.service.js';
import { TaskChecklistsService } from '../checklists/task-checklists.service.js';
import { TaskDashboardService } from '../dashboard/task-dashboard.service.js';
import type { TaskPositionChange } from './task-order.js';
import { parseGitHubPullRequest, readGitHubPullRequest } from './github-pull-request.js';

const userId = '8c19f71f-938f-437e-9f4d-6d3fab6d8105';
const groupId = 'c492431d-8a3c-4c26-b826-67eacfed43e8';
const boardId = 'c41b03cf-a7c2-497d-86dc-9a9f43976077';
const columnId = 'd518a5f8-f04a-4136-9a81-28af50d35ec9';
const otherColumnId = '8e7c21cb-65df-4c79-893b-55caab65049e';
const taskId = 'f6c3447d-61a7-4af3-b724-aeec501a8112';
const assigneeId = '4adf98cb-2181-47de-a7f5-73d2f5504300';
const labelId = '8d5d98cf-df3f-4f20-8ded-78c9c1eaa1a0';
const otherLabelId = 'd3591b39-9b82-43dc-af4a-0ef10dd27a77';

type LabelRecord = { id: string; name: string; color: string };
type BoardLabelRecord = LabelRecord & { boardId: string };

type TaskRecord = {
  id: string;
  columnId: string;
  title: string;
  description: string | null;
  githubPullRequestUrl?: string | null;
  cover?: string | null;
  coverThumbnail?: string | null;
  isCompleted: boolean;
  reviewPending: boolean;
  isBlocked: boolean;
  archivedAt: Date | null;
  priority: TaskPriority;
  assigneeId: string | null;
  createdBy: string;
  position: number;
  dueDate: Date | null;
  createdAt: Date;
  updatedAt: Date;
  assignee: { id: string; fullName: string; avatarUrl: string | null } | null;
  column: {
    id: string;
    boardId: string;
    name: string;
    position: number;
  };
  labels: { label: LabelRecord }[];
};

type BoardColumnRecord = {
  id: string;
  boardId: string;
  name: string;
  position: number;
  tasks: TaskRecord[];
};

type FixtureOptions = {
  tasks?: TaskRecord[];
  columnExists?: boolean;
  columnBoardId?: string;
  destinationColumnExists?: boolean;
  destinationBoardId?: string;
  assigneeIsMember?: boolean;
  hasBoardAccess?: boolean;
  requireTaskReview?: boolean;
  roles?: Record<string, 'OWNER' | 'MEMBER' | 'VIEWER'>;
  columns?: BoardColumnRecord[];
  boardLabels?: BoardLabelRecord[];
  rejectPositionWrites?: boolean;
};

function makeTask(
  id: string,
  position: number,
  taskColumnId = columnId,
): TaskRecord {
  const timestamp = new Date('2026-11-20T00:00:00.000Z');
  return {
    id,
    columnId: taskColumnId,
    title: `Task ${position}`,
    description: 'Task description',
    isCompleted: false,
    reviewPending: false,
    isBlocked: false,
    archivedAt: null,
    priority: TaskPriority.MEDIUM,
    assigneeId: null,
    createdBy: userId,
    position,
    dueDate: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    assignee: null,
    column: {
      id: taskColumnId,
      boardId,
      name: taskColumnId === otherColumnId ? 'Done' : 'To Do',
      position: taskColumnId === otherColumnId ? 1 : 0,
    },
    labels: [],
  };
}

function makeBoardLabel(
  id: string,
  name: string,
  labelBoardId = boardId,
): BoardLabelRecord {
  return { id, boardId: labelBoardId, name, color: '#3B82F6' };
}

function createFixture(options: FixtureOptions = {}) {
  const tasks = (options.tasks ?? []).map((task) => ({ ...task }));
  const checklistItems: Array<{ id: string; taskId: string; content: string; position: number; isCompleted: boolean }> = [];
  const boardLabels = options.boardLabels ?? [];
  const createData: Record<string, unknown>[] = [];
  const updateData: Record<string, unknown>[] = [];
  const updateWhere: unknown[] = [];
  const deletedWhere: unknown[] = [];
  const taskLabelDeleteWhere: unknown[] = [];
  const taskLabelCreateData: unknown[] = [];
  const activities: Prisma.BoardActivityCreateManyInput[] = [];
  const positionWrites: TaskPositionChange[][] = [];
  const orderLocks: string[][] = [];
  let transactionCount = 0;
  const boardColumns = options.columns ?? [
    {
      id: columnId,
      boardId,
      name: 'To Do',
      position: 0,
      tasks,
    },
    {
      id: otherColumnId,
      boardId,
      name: 'Done',
      position: 1,
      tasks: [],
    },
  ];

  const findTask = (id: string) => tasks.find((task) => task.id === id);
  const taskFindUnique = async ({
    where,
    select,
  }: {
    where: { id: string };
    select: Record<string, unknown>;
  }) => {
    const task = findTask(where.id);
    if (!task) {
      return null;
    }
    return select.title === true || select.labels !== undefined
      ? { ...task, labels: task.labels.map(({ label }) => ({ labelId: label.id, label })) }
      : {
          id: task.id,
          columnId: task.columnId,
          column: { boardId: task.column.boardId },
        };
  };

  const taskUpdateMany = async ({
    where,
    data,
  }: {
    where: { id: string; columnId?: string; column?: { boardId: string }; isCompleted?: boolean; reviewPending?: boolean; archivedAt?: Date | null };
    data: Record<string, unknown>;
  }) => {
    updateWhere.push(where);
    updateData.push(data);
    const task = tasks.find(
      (item) => item.id === where.id && (where.columnId === undefined || item.columnId === where.columnId)
        && (where.column === undefined || item.column.boardId === where.column.boardId)
        && (where.archivedAt === undefined || item.archivedAt?.getTime() === where.archivedAt?.getTime())
        && (where.isCompleted === undefined || item.isCompleted === where.isCompleted)
        && (where.reviewPending === undefined || item.reviewPending === where.reviewPending),
    );
    if (!task) {
      return { count: 0 };
    }
    Object.assign(task, data);
    if (typeof data.columnId === 'string') {
      task.column = {
        id: data.columnId,
        boardId,
        name: data.columnId === otherColumnId ? 'Done' : 'To Do',
        position: data.columnId === otherColumnId ? 1 : 0,
      };
    }
    return { count: 1 };
  };

  const transaction = {
    $executeRaw: async (query: TemplateStringsArray, json: string) => {
      if (query[0].includes('pg_advisory_xact_lock')) {
        orderLocks.push(JSON.parse(json) as string[]);
        return 0;
      }
      assert.match(query[0], /UPDATE tasks AS task/);
      const changes = JSON.parse(json) as TaskPositionChange[];
      positionWrites.push(changes);
      if (options.rejectPositionWrites) return 0;
      for (const change of changes) {
        const result = await taskUpdateMany({
          where: { id: change.id, columnId: change.fromColumnId, archivedAt: null },
          data: { columnId: change.columnId, position: change.position },
        });
        assert.equal(result.count, 1);
      }
      return changes.length;
    },
    group: { findUniqueOrThrow: async () => ({ requireTaskReview: options.requireTaskReview ?? false }) },
    boardActivity: { createMany: async ({ data }: { data: Prisma.BoardActivityCreateManyInput[] }) => {
      activities.push(...data);
      return { count: data.length };
    } },
    taskChecklistItem: {
      groupBy: async ({ where }: { where: { taskId: string } }) =>
        [false, true].flatMap((isCompleted) => {
          const count = checklistItems.filter(
            (item) => item.taskId === where.taskId && item.isCompleted === isCompleted,
          ).length;
          return count ? [{ isCompleted, _count: { _all: count } }] : [];
        }),
      aggregate: async ({ where }: { where: { taskId: string } }) => {
        const positions = checklistItems.filter((item) => item.taskId === where.taskId).map((item) => item.position);
        return { _max: { position: positions.length ? Math.max(...positions) : null } };
      },
      create: async ({ data }: { data: { taskId: string; content: string; position: number } }) => {
        const item = { ...data, id: String(checklistItems.length + 1), isCompleted: false };
        checklistItems.push(item);
        return item;
      },
      findMany: async ({ where }: { where: { taskId: string } }) =>
        checklistItems.filter((item) => item.taskId === where.taskId),
    },
    task: {
      aggregate: async ({ where }: { where: { columnId: string; archivedAt?: null } }) => {
        const positions = tasks
          .filter((task) => task.columnId === where.columnId && (where.archivedAt === undefined || task.archivedAt === null))
          .map(({ position }) => position);
        return {
          _max: { position: positions.length ? Math.max(...positions) : null },
        };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (typeof data.id === 'string' && findTask(data.id)) {
          throw new Prisma.PrismaClientKnownRequestError('Duplicate task ID', {
            code: 'P2002', clientVersion: 'test',
          });
        }
        createData.push(data);
        const created = makeTask(typeof data.id === 'string' ? data.id : taskId, data.position as number);
        Object.assign(created, data);
        tasks.push(created);
        return created;
      },
      deleteMany: async ({
        where,
      }: {
        where: { id: string; columnId: string };
      }) => {
        deletedWhere.push(where);
        const index = tasks.findIndex(
          (task) => task.id === where.id && task.columnId === where.columnId,
        );
        if (index < 0) {
          return { count: 0 };
        }
        tasks.splice(index, 1);
        return { count: 1 };
      },
      findMany: async ({ where }: { where: { columnId: { in: string[] }; archivedAt: null } }) =>
        tasks
          .filter((task) => where.columnId.in.includes(task.columnId) && task.archivedAt === null)
          .sort((left, right) => left.position - right.position || left.id.localeCompare(right.id))
          .map(({ id, columnId, position }) => ({ id, columnId, position })),
      findUnique: taskFindUnique,
      updateMany: taskUpdateMany,
    },
    boardLabel: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        boardLabels.filter(({ id }) => where.id.in.includes(id)),
    },
    taskLabel: {
      deleteMany: async ({
        where,
      }: {
        where: { taskId: string; labelId: string | { in: string[] } };
      }) => {
        taskLabelDeleteWhere.push(where);
        const task = findTask(where.taskId);
        if (!task) {
          return { count: 0 };
        }
        const removedIds = typeof where.labelId === 'string'
          ? [where.labelId]
          : where.labelId.in;
        const remaining = task.labels.filter(({ label }) => !removedIds.includes(label.id));
        const count = task.labels.length - remaining.length;
        task.labels = remaining;
        return { count };
      },
      createMany: async ({
        data,
      }: {
        data: { taskId: string; labelId: string }[];
      }) => {
        taskLabelCreateData.push(...data);
        for (const {
          taskId: assignedTaskId,
          labelId: assignedLabelId,
        } of data) {
          const task = findTask(assignedTaskId);
          const label = boardLabels.find(({ id }) => id === assignedLabelId);
          if (task && label) {
            task.labels.push({
              label: { id: label.id, name: label.name, color: label.color },
            });
          }
        }
        return { count: data.length };
      },
    },
    column: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (
          (where.id === columnId && options.columnExists === false) ||
          (where.id === otherColumnId &&
            options.destinationColumnExists === false)
        ) {
          return null;
        }
        if (where.id !== columnId && where.id !== otherColumnId) {
          return null;
        }
        return {
          id: where.id,
          name: where.id === otherColumnId ? 'Done' : 'To Do',
          boardId:
            where.id === otherColumnId
              ? (options.destinationBoardId ?? boardId)
              : boardId,
        };
      },
    },
  };

  const prisma = {
    $transaction: async <T>(
      callback: ((tx: Prisma.TransactionClient) => Promise<T>) | Promise<unknown>[],
    ) => {
      transactionCount++;
      if (Array.isArray(callback)) return Promise.all(callback);
      return callback(transaction as unknown as Prisma.TransactionClient);
    },
    column: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (options.columnExists === false) {
          return null;
        }
        return {
          id: where.id,
          boardId: options.columnBoardId ?? boardId,
        };
      },
      findMany: async () => boardColumns,
    },
    membership: {
      findUnique: async ({
        where,
      }: {
        where: { groupId_userId: { groupId: string; userId: string } };
      }) =>
        where.groupId_userId.userId === assigneeId &&
        options.assigneeIsMember === false
          ? null
          : { userId: where.groupId_userId.userId },
    },
    task: {
      count: async () => tasks.length,
      findFirst: async ({ where, select }: {
        where: { id: string; createdBy: string; column: { boardId: string } };
        select: Record<string, unknown>;
      }) => {
        const task = findTask(where.id);
        return task?.createdBy === where.createdBy && task.column.boardId === where.column.boardId
          ? taskFindUnique({ where, select }) : null;
      },
      findMany: async () => tasks,
      findUnique: taskFindUnique,
      updateMany: taskUpdateMany,
    },
    boardLabel: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        boardLabels.find(({ id }) => id === where.id) ?? null,
    },
    taskLabel: transaction.taskLabel,
    taskChecklistItem: transaction.taskChecklistItem,
  } as unknown as PrismaService;

  const boardsService = {
    findOne: async (actorId: string, requestedBoardId: string, access = 'read') => {
      const role = options.roles?.[actorId];
      if (options.hasBoardAccess === false) {
        throw new ForbiddenException('Not a group member.');
      }
      if (options.roles && (!role || (role === 'VIEWER' && access !== 'read') || (access === 'manage' && role !== 'OWNER'))) {
        throw new ForbiddenException('Insufficient project permissions.');
      }
      return { id: requestedBoardId, groupId };
    },
  } as unknown as BoardsService;
  boardsService.assertAccess = boardsService.findOne;

  return {
    service: new TasksService(
      prisma,
      boardsService,
      new TaskCommentsService(prisma, boardsService),
      new TaskChecklistsService(prisma, boardsService),
      new TaskDashboardService(prisma),
    ),
    tasks,
    createData,
    updateData,
    updateWhere,
    deletedWhere,
    taskLabelDeleteWhere,
    taskLabelCreateData,
    activities,
    positionWrites,
    orderLocks,
    getTransactionCount: () => transactionCount,
    boardColumns,
  };
}

test('retrying task creation with the same request ID returns the saved task once', async () => {
  const { service, activities, tasks } = createFixture();
  const dto = { clientRequestId: taskId, columnId, title: 'Save once' };
  const create = () => activityWriter.run(async (tx, events) => {
    await tx.boardActivity.createMany({ data: events });
  }, () => service.create(userId, boardId, dto));
  const created = await create();
  assert.equal(created.id, taskId);
  assert.deepEqual(await create(), created);
  assert.equal(tasks.length, 1);
  assert.equal(activities.length, 1);
  await assert.rejects(service.create(assigneeId, boardId, dto), ConflictException);
});

test('only the project owner can decide a review submitted by a member', async () => {
  const { service } = createFixture({
    tasks: [makeTask(taskId, 0)],
    requireTaskReview: true,
    roles: { owner: 'OWNER', member: 'MEMBER', viewer: 'VIEWER' },
  });

  await assert.rejects(service.update('viewer', taskId, { isCompleted: true }), ForbiddenException);
  const submitted = await service.update('member', taskId, { isCompleted: true });
  assert.equal(submitted.reviewPending, true);
  assert.equal(submitted.isCompleted, false);
  await assert.rejects(service.update('member', taskId, { reviewAction: 'approve' }), ForbiddenException);
  const retried = await service.update('member', taskId, { isCompleted: true });
  assert.equal(retried.isCompleted, false);

  const returned = await service.update('owner', taskId, { reviewAction: 'request_changes' });
  assert.equal(returned.reviewPending, false);
  assert.equal(returned.isCompleted, false);
  await service.update('member', taskId, { isCompleted: true });
  const completed = await service.update('owner', taskId, { reviewAction: 'approve' });
  assert.equal(completed.reviewPending, false);
  assert.equal(completed.isCompleted, true);
  await assert.rejects(service.update('owner', taskId, { reviewAction: 'approve' }), ConflictException);
});

test('a member can complete a task directly when project review is disabled', async () => {
  const { service } = createFixture({ tasks: [makeTask(taskId, 0)] });
  const completed = await service.update(userId, taskId, { isCompleted: true });
  assert.equal(completed.isCompleted, true);
  assert.equal(completed.reviewPending, false);
});

test('create appends a task with default priority and validates its assignee', async () => {
  const { service, createData, getTransactionCount } = createFixture({
    tasks: [makeTask('600fda76-127c-41d9-bdc8-442693d62043', 0)],
  });

  const result = await service.create(userId, boardId, {
    columnId,
    title: 'Implement Login API',
    assigneeId,
    dueDate: '2026-11-25T00:00:00.000Z',
  });

  assert.equal(createData[0].createdBy, userId);
  assert.equal(createData[0].columnId, columnId);
  assert.equal(createData[0].position, 1);
  assert.equal(createData[0].priority, TaskPriority.MEDIUM);
  assert.equal(createData[0].assigneeId, assigneeId);
  assert.equal(
    (createData[0].dueDate as Date).toISOString(),
    '2026-11-25T00:00:00.000Z',
  );
  assert.equal(result.position, 1);
  assert.equal(getTransactionCount(), 1);
});

test('task cover can be saved, read in details, and removed', async () => {
  const { service } = createFixture({ tasks: [makeTask(taskId, 0)] });
  assert.deepEqual(await service.setCover(userId, taskId, 'aurora'), { cover: 'aurora' });
  assert.equal((await service.findOne(userId, taskId)).coverThumbnail, 'aurora');

  const cover = 'data:image/jpeg;base64,/9j/AAAA';
  const thumbnail = 'data:image/jpeg;base64,/9j/BBBB';
  await service.setCover(userId, taskId, cover, thumbnail);
  const details = await service.findOne(userId, taskId);
  assert.equal(details.cover, cover);
  assert.equal(details.coverThumbnail, thumbnail);

  assert.deepEqual(await service.setCover(userId, taskId, null), { cover: null });
  const cleared = await service.findOne(userId, taskId);
  assert.equal(cleared.cover, null);
  assert.equal(cleared.coverThumbnail, null);
});

test('a task can link or unlink a canonical GitHub pull request URL', async () => {
  const { service } = createFixture({ tasks: [makeTask(taskId, 0)] });
  const url = 'https://github.com/team/project/pull/42';
  const linked = await service.update(userId, taskId, { githubPullRequestUrl: ` ${url}/ ` });
  assert.equal(linked.githubPullRequestUrl, url);
  const reloaded = await service.findOne(userId, taskId);
  assert.equal(reloaded.githubPullRequestUrl, url);
  const unlinked = await service.update(userId, taskId, { githubPullRequestUrl: null });
  assert.equal(unlinked.githubPullRequestUrl, null);
  assert.throws(() => parseGitHubPullRequest('https://github.com/team/project/issues/42'), BadRequestException);
  assert.throws(() => parseGitHubPullRequest('https://other.test/team/project/pull/42'), BadRequestException);
});

test('the GitHub pull request status uses the published PR fields', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://api.github.com/repos/team/project/pulls/42');
    return Response.json({ title: 'Fix login', state: 'closed', merged: true });
  });
  const result = await readGitHubPullRequest('https://github.com/team/project/pull/42');
  assert.equal(result.number, 42);
  assert.equal(result.title, 'Fix login');
  assert.equal(result.status, 'merged');
});

test('non-members cannot fetch GitHub details for a linked task', async (t) => {
  const task = { ...makeTask(taskId, 0), githubPullRequestUrl: 'https://github.com/team/project/pull/42' };
  const { service } = createFixture({ tasks: [task], hasBoardAccess: false });
  const request = t.mock.method(globalThis, 'fetch', async () => new Response());
  await assert.rejects(service.findGitHubPullRequest(userId, taskId), ForbiddenException);
  assert.equal(request.mock.callCount(), 0);
});

test('interceptor records task edits and moves with the authenticated actor only after the work succeeds', async () => {
  const { service, activities } = createFixture({ tasks: [makeTask(taskId, 0)] });
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ method: 'PATCH', user: { id: userId } }) }),
  } as unknown as ExecutionContext;
  const interceptor = new ActivityInterceptor();
  const intercept = <T>(work: () => Promise<T>) => firstValueFrom(
    interceptor.intercept(context, { handle: () => defer(work) }),
  );

  await intercept(() => service.update(userId, taskId, { title: 'Updated title' }));
  await intercept(() => service.move(userId, taskId, { destinationColumnId: otherColumnId, position: 0 }));
  await assert.rejects(intercept(() => service.move(userId, taskId, { destinationColumnId: 'missing', position: 0 })));

  assert.deepEqual(activities.map((activity) => ({
    action: activity.action, actorId: activity.actorId, taskId: activity.taskId, boardId: activity.boardId,
  })), [
    { action: ActivityAction.TASK_UPDATED, actorId: userId, taskId, boardId },
    { action: ActivityAction.TASK_MOVED, actorId: userId, taskId, boardId },
  ]);
  assert.deepEqual(activities[1].metadata, {
    taskTitle: 'Updated title', fromColumn: 'To Do', toColumn: 'Done', fromPosition: 0, toPosition: 0,
  });
});

test('my tasks reads assignments from two projects and applies the membership scope to the list and count', async () => {
  const secondProject = '00000000-0000-4000-8000-000000000010';
  const privateProject = '00000000-0000-4000-8000-000000000011';
  const makeAssignment = (id: string, projectId: string, members: string[], assignedTo = userId) => {
    const task = makeTask(id, 0);
    return {
      ...task,
      assigneeId: assignedTo,
      column: { ...task.column, board: { name: 'Kanban', group: { id: projectId, name: projectId } } },
      members,
    };
  };
  const assignments = [
    makeAssignment('first-task', groupId, [userId]),
    makeAssignment('second-task', secondProject, [userId]),
    makeAssignment('private-task', privateProject, [assigneeId]),
    makeAssignment('other-person-task', groupId, [userId], assigneeId),
    { ...makeAssignment('archived-task', groupId, [userId]), archivedAt: new Date() },
  ];
  function matching(where: Prisma.TaskWhereInput) {
    assert.deepEqual(where, {
      assigneeId: userId,
      archivedAt: null,
      column: { board: { group: { memberships: { some: { userId } } } } },
    });
    return assignments.filter((task) => task.assigneeId === userId && task.members.includes(userId) && task.archivedAt === null);
  }
  const prisma = {
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    task: {
      findMany: async ({ where }: { where: Prisma.TaskWhereInput }) =>
        matching(where).map(({ members: _members, ...task }) => task),
      count: async ({ where }: { where: Prisma.TaskWhereInput }) => matching(where).length,
    },
  } as unknown as PrismaService;

  const result = await new TaskDashboardService(prisma).findAssignedToUser(userId, { page: 1, limit: 25 });
  assert.deepEqual(result.items.map((task) => [task.id, task.project.id, task.boardName]), [
    ['first-task', groupId, 'Kanban'],
    ['second-task', secondProject, 'Kanban'],
  ]);
  assert.equal(result.meta.total, 2);
});

test('create can reuse authorization for the same board and actor only', async () => {
  const { service } = createFixture({ hasBoardAccess: false });
  const access = { boardId, groupId, userId };
  const dto = { columnId, title: 'Authorized task' };

  await assert.rejects(() => service.create(userId, boardId, dto, { ...access, boardId: 'other' }), ForbiddenException);
  await assert.rejects(() => service.create(userId, boardId, dto, { ...access, userId: 'other' }), ForbiddenException);
  const task = await service.create(userId, boardId, dto, access);
  assert.equal(task.title, dto.title);
  assert.deepEqual(task.labels, []);
});

test('create starts at position zero when the column has no tasks', async () => {
  const { service, createData } = createFixture();

  await service.create(userId, boardId, { columnId, title: 'First task' });

  assert.equal(createData[0].position, 0);
});

test('create rejects a column from another board', async () => {
  const { service, createData } = createFixture({
    columnBoardId: '4adf98cb-2181-47de-a7f5-73d2f5504300',
  });

  await assert.rejects(
    service.create(userId, boardId, { columnId, title: 'Task' }),
    BadRequestException,
  );
  assert.deepEqual(createData, []);
});

test('create rejects an assignee who is not a group member', async () => {
  const { service, createData } = createFixture({ assigneeIsMember: false });

  await assert.rejects(
    service.create(userId, boardId, {
      columnId,
      title: 'Task',
      assigneeId,
    }),
    BadRequestException,
  );
  assert.deepEqual(createData, []);
});

test('board task listing includes columns and their tasks', async () => {
  const expectedColumns = [
    { ...createFixture().boardColumns[0], tasks: [makeTask(taskId, 0)] },
    { ...createFixture().boardColumns[1], tasks: [] },
  ];
  const { service } = createFixture({
    columns: expectedColumns,
    tasks: expectedColumns.flatMap(({ tasks }) => tasks),
  });

  const result = await service.findAllByBoard(userId, boardId);

  assert.deepEqual(result, {
    items: expectedColumns,
    meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
  });
});

test('task details require board membership', async () => {
  const { service } = createFixture({
    tasks: [makeTask(taskId, 0)],
    hasBoardAccess: false,
  });

  await assert.rejects(service.findOne(userId, taskId), ForbiddenException);
});

test('update allows clearing description, assignee, and due date', async () => {
  const { service, tasks, updateData } = createFixture({
    tasks: [makeTask(taskId, 0)],
  });

  const result = await service.update(userId, taskId, {
    description: null,
    assigneeId: null,
    dueDate: null,
  });

  assert.deepEqual(updateData[0], {
    description: null,
    assigneeId: null,
    dueDate: null,
  });
  assert.equal(tasks[0].description, null);
  assert.equal(tasks[0].assigneeId, null);
  assert.equal(tasks[0].dueDate, null);
  assert.equal(result.columnId, columnId);
});

test('update rejects an assignee outside the group', async () => {
  const { service, updateData } = createFixture({
    tasks: [makeTask(taskId, 0)],
    assigneeIsMember: false,
  });

  await assert.rejects(
    service.update(userId, taskId, { assigneeId }),
    BadRequestException,
  );
  assert.deepEqual(updateData, []);
});

test('task completion can be toggled without moving the task', async () => {
  const { service } = createFixture({ tasks: [makeTask(taskId, 0)] });
  const completed = await service.update(userId, taskId, { isCompleted: true });
  assert.equal(completed.isCompleted, true);
  assert.equal(completed.columnId, columnId);
  const reopened = await service.update(userId, taskId, { isCompleted: false });
  assert.equal(reopened.isCompleted, false);
  assert.equal(reopened.columnId, columnId);
});

test('permanent deletion requires an archived task and leaves active positions alone', async () => {
  const first = makeTask('600fda76-127c-41d9-bdc8-442693d62043', 0);
  const deleted = makeTask(taskId, 1);
  const last = makeTask('b2c7ca1c-53d0-4686-bf72-aeab3f3c8172', 2);
  const { service, tasks, deletedWhere } = createFixture({
    tasks: [first, deleted, last],
  });

  await assert.rejects(service.remove(userId, taskId), { status: 409 });
  const archived = await service.setArchived(userId, taskId, true);
  const result = await service.remove(userId, taskId);

  assert.deepEqual(deletedWhere, [{ id: taskId, columnId, archivedAt: archived.archivedAt }]);
  assert.deepEqual(
    tasks.map(({ id, position }) => ({ id, position })),
    [
      { id: first.id, position: 0 },
      { id: last.id, position: 2 },
    ],
  );
  assert.deepEqual(result, { message: 'Đã xóa task.' });
});

test('archive preserves task identity, prevents edits and restores at the end of its column', async () => {
  const task = makeTask(taskId, 0);
  const other = makeTask('b2c7ca1c-53d0-4686-bf72-aeab3f3c8172', 3);
  const { service } = createFixture({ tasks: [task, other] });
  const archived = await service.setArchived(userId, taskId, true);
  assert.ok(archived.archivedAt instanceof Date);
  assert.deepEqual(await service.setArchived(userId, taskId, true), archived);
  assert.equal((await service.findOne(userId, taskId)).id, taskId);
  await assert.rejects(service.update(userId, taskId, { title: 'Blocked edit' }), { status: 409 });
  await assert.rejects(service.move(userId, taskId, { destinationColumnId: columnId, position: 0 }), { status: 409 });
  assert.deepEqual(await service.setArchived(userId, taskId, false), { archivedAt: null });
  const restored = await service.findOne(userId, taskId);
  assert.equal(restored.id, taskId);
  assert.equal(restored.title, task.title);
  assert.equal(restored.columnId, columnId);
  assert.equal(restored.position, 4);
});

test('blocking a task keeps it in its current lifecycle column', async () => {
  const { service } = createFixture({ tasks: [makeTask(taskId, 0)] });
  const updated = await service.update(userId, taskId, { isBlocked: true });
  assert.equal(updated.isBlocked, true);
  assert.equal(updated.columnId, columnId);
  assert.equal(updated.isCompleted, false);
});

test('move reorders tasks within the same column', async () => {
  const first = makeTask('600fda76-127c-41d9-bdc8-442693d62043', 0);
  const second = makeTask('b2c7ca1c-53d0-4686-bf72-aeab3f3c8172', 1);
  const moving = makeTask(taskId, 2);
  const { service, tasks, getTransactionCount, positionWrites } = createFixture({
    tasks: [first, second, moving],
  });

  const result = await service.move(userId, taskId, {
    destinationColumnId: columnId,
    position: 0,
  });

  assert.deepEqual(
    tasks
      .map(({ id, position }) => ({ id, position }))
      .sort((left, right) => left.position - right.position),
    [
      { id: taskId, position: 0 },
      { id: first.id, position: 1 },
      { id: second.id, position: 2 },
    ],
  );
  assert.equal(result.columnId, columnId);
  assert.equal(result.position, 0);
  assert.equal(getTransactionCount(), 1);
  assert.deepEqual(positionWrites.map((rows) => rows.length), [3]);
});

test('move between columns reindexes both source and destination columns', async () => {
  const sourceFirst = makeTask('600fda76-127c-41d9-bdc8-442693d62043', 0);
  const moving = makeTask(taskId, 1);
  const sourceLast = makeTask('b2c7ca1c-53d0-4686-bf72-aeab3f3c8172', 2);
  const destinationFirst = makeTask(
    'f0766eef-dc0d-46a8-8462-d1fdd90c2ab3',
    0,
    otherColumnId,
  );
  const destinationLast = makeTask(
    'c31ad579-e661-4260-8d35-cce8aa40be49',
    1,
    otherColumnId,
  );
  const { service, tasks } = createFixture({
    tasks: [sourceFirst, moving, sourceLast, destinationFirst, destinationLast],
  });

  const result = await service.move(userId, taskId, {
    destinationColumnId: otherColumnId,
    position: 1,
  });

  assert.deepEqual(
    tasks
      .filter(({ columnId: currentColumnId }) => currentColumnId === columnId)
      .map(({ id, position }) => ({ id, position }))
      .sort((left, right) => left.position - right.position),
    [
      { id: sourceFirst.id, position: 0 },
      { id: sourceLast.id, position: 1 },
    ],
  );
  assert.deepEqual(
    tasks
      .filter(
        ({ columnId: currentColumnId }) => currentColumnId === otherColumnId,
      )
      .map(({ id, position }) => ({ id, position }))
      .sort((left, right) => left.position - right.position),
    [
      { id: destinationFirst.id, position: 0 },
      { id: taskId, position: 1 },
      { id: destinationLast.id, position: 2 },
    ],
  );
  assert.equal(result.columnId, otherColumnId);
  assert.equal(result.position, 1);
});

test('moving the last card skips writes to unchanged source positions', async () => {
  const sourceCards = ['a', 'b', 'c'].map((id, position) => makeTask(id, position));
  const { service, positionWrites, orderLocks } = createFixture({
    tasks: [...sourceCards, makeTask(taskId, sourceCards.length)],
  });

  const result = await service.move(userId, taskId, { destinationColumnId: otherColumnId, position: 0 });

  assert.equal(result.position, 0);
  assert.equal(result.columnId, otherColumnId);
  assert.deepEqual(positionWrites, [[{ id: taskId, fromColumnId: columnId, columnId: otherColumnId, position: 0 }]]);
  assert.deepEqual(orderLocks, [[columnId, otherColumnId]]);
});

test('moving a card to its existing position skips the position update', async () => {
  const { service, positionWrites } = createFixture({ tasks: [makeTask(taskId, 0)] });
  const result = await service.move(userId, taskId, { destinationColumnId: columnId, position: 0 });
  assert.equal(result.position, 0);
  assert.equal(positionWrites.length, 0);
});

test('move reports a conflict if a task no longer matches the batch update', async () => {
  const { service, tasks, positionWrites } = createFixture({
    tasks: [makeTask(taskId, 0)],
    rejectPositionWrites: true,
  });
  await assert.rejects(
    service.move(userId, taskId, { destinationColumnId: otherColumnId, position: 0 }),
    ConflictException,
  );
  assert.equal(tasks[0].columnId, columnId);
  assert.equal(positionWrites.length, 1);
});

test('a newly created task keeps its checklist when moved and read again', async () => {
  const { service } = createFixture();
  const task = await service.create(userId, boardId, { title: 'New task', columnId });
  const item = await service.createChecklistItem(userId, task.id, { content: 'Review changes' });

  await service.move(userId, task.id, { destinationColumnId: otherColumnId, position: 0 });

  const persistedTask = await service.findOne(userId, task.id);
  const checklist = await service.findChecklistItems(userId, task.id);
  assert.equal(persistedTask.columnId, otherColumnId);
  assert.deepEqual(checklist, {
    items: [item],
    totalItems: 1,
    completedItems: 0,
    progress: 0,
  });
});

test('move clamps an out-of-range position to the destination end', async () => {
  const moving = makeTask(taskId, 0);
  const destinationFirst = makeTask(
    'f0766eef-dc0d-46a8-8462-d1fdd90c2ab3',
    0,
    otherColumnId,
  );
  const { service, tasks } = createFixture({
    tasks: [moving, destinationFirst],
  });

  await service.move(userId, taskId, {
    destinationColumnId: otherColumnId,
    position: 99,
  });

  assert.deepEqual(
    tasks
      .filter(
        ({ columnId: currentColumnId }) => currentColumnId === otherColumnId,
      )
      .map(({ id, position }) => ({ id, position }))
      .sort((left, right) => left.position - right.position),
    [
      { id: destinationFirst.id, position: 0 },
      { id: taskId, position: 1 },
    ],
  );
});

test('move rejects missing or cross-board destination columns', async () => {
  const { service: missingService } = createFixture({
    tasks: [makeTask(taskId, 0)],
    destinationColumnExists: false,
  });
  await assert.rejects(
    missingService.move(userId, taskId, {
      destinationColumnId: otherColumnId,
      position: 0,
    }),
    NotFoundException,
  );

  const { service: otherBoardService, updateData } = createFixture({
    tasks: [makeTask(taskId, 0)],
    destinationBoardId: '4adf98cb-2181-47de-a7f5-73d2f5504300',
  });
  await assert.rejects(
    otherBoardService.move(userId, taskId, {
      destinationColumnId: otherColumnId,
      position: 0,
    }),
    BadRequestException,
  );
  assert.deepEqual(updateData, []);
});

test('move requires access to the task board', async () => {
  const { service, getTransactionCount } = createFixture({
    tasks: [makeTask(taskId, 0)],
    hasBoardAccess: false,
  });

  await assert.rejects(
    service.move(userId, taskId, {
      destinationColumnId: otherColumnId,
      position: 0,
    }),
    ForbiddenException,
  );
  assert.equal(getTransactionCount(), 0);
});

test('setLabels replaces task labels atomically and returns label details', async () => {
  const task = makeTask(taskId, 0);
  task.labels = [
    { label: { id: otherLabelId, name: 'Old', color: '#EF4444' } },
  ];
  const firstLabel = makeBoardLabel(labelId, 'Frontend');
  const {
    service,
    tasks,
    taskLabelCreateData,
    taskLabelDeleteWhere,
    getTransactionCount,
  } = createFixture({
    tasks: [task],
    boardLabels: [firstLabel],
  });

  const result = await service.setLabels(userId, taskId, {
    labelIds: [labelId],
  });

  assert.deepEqual(taskLabelDeleteWhere, [{ taskId, labelId: { in: [otherLabelId] } }]);
  assert.deepEqual(taskLabelCreateData, [
    { taskId, labelId },
  ]);
  assert.deepEqual(result.labels, [
    { id: labelId, name: 'Frontend', color: '#3B82F6' },
  ]);
  assert.deepEqual(
    tasks[0].labels.map(({ label }) => label.id),
    [labelId],
  );
  assert.equal(getTransactionCount(), 1);
});

test('setLabels with an empty list removes all current labels', async () => {
  const task = makeTask(taskId, 0);
  task.labels = [
    { label: { id: labelId, name: 'Frontend', color: '#3B82F6' } },
  ];
  const { service, tasks, taskLabelCreateData } = createFixture({
    tasks: [task],
  });

  const result = await service.setLabels(userId, taskId, { labelIds: [] });

  assert.deepEqual(result.labels, []);
  assert.deepEqual(tasks[0].labels, []);
  assert.deepEqual(taskLabelCreateData, []);
});

test('setLabels rejects duplicate IDs and labels from another board', async () => {
  const task = makeTask(taskId, 0);
  const { service, taskLabelDeleteWhere, getTransactionCount } = createFixture({
    tasks: [task],
    boardLabels: [makeBoardLabel(labelId, 'External', otherColumnId)],
  });

  await assert.rejects(
    service.setLabels(userId, taskId, { labelIds: [labelId, labelId] }),
    BadRequestException,
  );
  assert.equal(getTransactionCount(), 0);

  await assert.rejects(
    service.setLabels(userId, taskId, { labelIds: [labelId] }),
    BadRequestException,
  );
  assert.deepEqual(taskLabelDeleteWhere, []);
});

test('setLabels rejects IDs for labels that do not exist', async () => {
  const { service, taskLabelDeleteWhere } = createFixture({
    tasks: [makeTask(taskId, 0)],
  });

  await assert.rejects(
    service.setLabels(userId, taskId, { labelIds: [labelId] }),
    NotFoundException,
  );
  assert.deepEqual(taskLabelDeleteWhere, []);
});

test('removeLabel removes only an existing same-board task assignment', async () => {
  const task = makeTask(taskId, 0);
  task.labels = [
    { label: { id: labelId, name: 'Frontend', color: '#3B82F6' } },
  ];
  const { service, tasks, taskLabelDeleteWhere } = createFixture({
    tasks: [task],
    boardLabels: [makeBoardLabel(labelId, 'Frontend')],
  });

  const result = await service.removeLabel(userId, taskId, labelId);

  assert.deepEqual(taskLabelDeleteWhere, [{ taskId, labelId }]);
  assert.deepEqual(tasks[0].labels, []);
  assert.deepEqual(result, { message: 'Đã xóa label khỏi task.' });

  const unassignedFixture = createFixture({
    tasks: [makeTask(taskId, 0)],
    boardLabels: [makeBoardLabel(labelId, 'Frontend')],
  });
  await assert.rejects(
    unassignedFixture.service.removeLabel(userId, taskId, labelId),
    NotFoundException,
  );
});

test('missing tasks and empty updates return not found and bad request', async () => {
  const { service } = createFixture();

  await assert.rejects(service.findOne(userId, taskId), NotFoundException);
  await assert.rejects(service.update(userId, taskId, {}), BadRequestException);
  await assert.rejects(service.remove(userId, taskId), NotFoundException);
});
