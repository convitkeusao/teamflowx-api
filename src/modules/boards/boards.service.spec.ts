import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { GroupRole, Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BoardsService } from './boards.service.js';

const groupId = 'c492431d-8a3c-4c26-b826-67eacfed43e8';
const userId = '8c19f71f-938f-437e-9f4d-6d3fab6d8105';
const boardId = 'c41b03cf-a7c2-497d-86dc-9a9f43976077';

type FixtureOptions = {
  groupExists?: boolean;
  isMember?: boolean;
  role?: GroupRole;
  boardExists?: boolean;
  updateCount?: number;
  deleteCount?: number;
  columnCreationError?: Error;
};

function createFixture(options: FixtureOptions = {}) {
  const createdData: Record<string, unknown>[] = [];
  const defaultColumnData: Record<string, unknown>[] = [];
  const findManyArgs: unknown[] = [];
  const boardSelects: Record<string, unknown>[] = [];
  const updateData: unknown[] = [];
  const deleteWhere: unknown[] = [];
  const boardRecord = {
    id: boardId,
    groupId,
    name: 'Website Development',
    description: 'Manage website development tasks',
    columnsLocked: false,
    createdBy: userId,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
    creator: { id: userId, fullName: 'Member', avatarUrl: null },
  };

  const transaction = {
    board: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        createdData.push(data);
        return boardRecord;
      },
    },
    column: {
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
        defaultColumnData.push(...data);
        if (options.columnCreationError) {
          throw options.columnCreationError;
        }
        return { count: data.length };
      },
    },
  };

  const prisma = {
    group: {
      findUnique: async () =>
        options.groupExists === false ? null : { id: groupId },
    },
    membership: {
      findUnique: async () =>
        options.isMember === false || options.groupExists === false
          ? null
          : { role: options.role ?? GroupRole.MEMBER },
    },
    board: {
      findMany: async (args: unknown) => {
        findManyArgs.push(args);
        return [boardRecord];
      },
      findUnique: async ({ select }: { select: Record<string, unknown> }) => {
        boardSelects.push(select);
        if (options.boardExists === false) {
          return null;
        }
        return select.name === true ? boardRecord : { id: boardId, groupId };
      },
      update: async ({ data }: { where: unknown; data: unknown }) => {
        updateData.push(data);
        if (options.updateCount === 0) {
          throw new Prisma.PrismaClientKnownRequestError('Board was deleted', {
            code: 'P2025',
            clientVersion: 'test',
          });
        }
        return boardRecord;
      },
      deleteMany: async ({ where }: { where: unknown }) => {
        deleteWhere.push(where);
        return { count: options.deleteCount ?? 1 };
      },
    },
  } as unknown as PrismaService;

  return {
    service: new BoardsService(prisma),
    createdData,
    defaultColumnData,
    transaction: transaction as unknown as Prisma.TransactionClient,
    findManyArgs,
    boardSelects,
    updateData,
    deleteWhere,
    boardRecord,
  };
}

test('owner, admin and member can update and delete existing boards', async () => {
  for (const role of [GroupRole.OWNER, GroupRole.MEMBER]) {
    const {
      service,
      updateData,
      deleteWhere,
    } = createFixture({ role });

    const updated = await service.update(userId, boardId, {
      name: 'Updated Board',
    });
    const deleted = await service.remove(userId, boardId);

    assert.deepEqual(updateData, [{ name: 'Updated Board' }], `${role} update`);
    assert.equal(updated.name, 'Website Development');
    assert.deepEqual(deleteWhere, [{ id: boardId, groupId }], `${role} delete`);
    assert.deepEqual(deleted, { message: 'Đã xóa board.' });
  }
});

test('viewer can read a board but cannot write through the data service', async () => {
  const { service, boardRecord, updateData, deleteWhere } = createFixture({ role: GroupRole.VIEWER });
  assert.deepEqual(await service.findOne(userId, boardId), boardRecord);
  await assert.rejects(service.findOne(userId, boardId, 'write'), ForbiddenException);
  await assert.rejects(service.update(userId, boardId, { name: 'Denied' }), ForbiddenException);
  await assert.rejects(service.remove(userId, boardId), ForbiddenException);
  assert.deepEqual(updateData, []);
  assert.deepEqual(deleteWhere, []);
});

test('only project managers have access to permanent task deletion', async () => {
  const member = createFixture({ role: GroupRole.MEMBER });
  await assert.rejects(member.service.findOne(userId, boardId, 'manage'), ForbiddenException);
  for (const role of [GroupRole.OWNER]) {
    const manager = createFixture({ role });
    assert.deepEqual(await manager.service.findOne(userId, boardId, 'manage'), manager.boardRecord);
  }
});

test('new project boards use the development workflow by default', async () => {
  const { service, transaction, createdData, defaultColumnData } = createFixture();
  await service.createInTransaction(transaction, userId, groupId, 'Kanban');
  assert.deepEqual(createdData, [
    { createdBy: userId, groupId, name: 'Kanban' },
  ]);
  assert.deepEqual(
    defaultColumnData.map(({ name, position }) => ({ name, position })),
    [
      { name: 'Backlog', position: 0 },
      { name: 'Sẵn sàng', position: 1 },
      { name: 'Đang làm', position: 2 },
      { name: 'Chờ review', position: 3 },
      { name: 'Hoàn thành', position: 4 },
    ],
  );
});

test('blank project boards are created without columns', async () => {
  const { service, transaction, createdData, defaultColumnData } = createFixture();
  await service.createInTransaction(transaction, userId, groupId, 'Kanban', 'blank');
  assert.deepEqual(createdData, [{ createdBy: userId, groupId, name: 'Kanban' }]);
  assert.deepEqual(defaultColumnData, []);
});

test('the content template creates ordered columns with explicit workflow statuses', async () => {
  const { service, transaction, defaultColumnData } = createFixture();
  await service.createInTransaction(transaction, userId, groupId, 'Kanban', 'content');
  assert.deepEqual(
    defaultColumnData.map(({ name, status, position }) => [name, status, position]),
    [
      ['Ý tưởng', 'backlog', 0],
      ['Đang soạn', 'progress', 1],
      ['Duyệt nội dung', 'review', 2],
      ['Đã lên lịch', 'todo', 3],
      ['Đã xuất bản', 'done', 4],
    ],
  );
});

test('board creation fails when creating default columns fails', async () => {
  const { service, transaction } = createFixture({
    columnCreationError: new Error('column insert failed'),
  });

  await assert.rejects(
    service.createInTransaction(transaction, userId, groupId, 'Kanban'),
    { message: 'column insert failed' },
  );
});

test('group members can list only the boards scoped to their group', async () => {
  const { service, findManyArgs, boardRecord } = createFixture();

  const result = await service.findAllByGroup(userId, groupId);

  assert.deepEqual(result, [boardRecord]);
  assert.deepEqual(findManyArgs[0], {
    where: { groupId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      groupId: true,
      name: true,
      description: true,
      columnsLocked: true,
      createdBy: true,
      createdAt: true,
      updatedAt: true,
      creator: { select: { id: true, fullName: true, avatarUrl: true } },
    },
  });
});

test('group members can read board details', async () => {
  const { service, boardRecord } = createFixture();

  assert.deepEqual(await service.findOne(userId, boardId), boardRecord);
});

test('board column locking can be saved and released', async () => {
  const { service, updateData } = createFixture();
  await service.update(userId, boardId, { columnsLocked: true });
  await service.update(userId, boardId, { columnsLocked: false });
  assert.deepEqual(updateData, [{ columnsLocked: true }, { columnsLocked: false }]);
});

test('non-members cannot access group boards or modify them', async () => {
  const service = createFixture({ isMember: false }).service;

  await assert.rejects(
    service.findAllByGroup(userId, groupId),
    ForbiddenException,
  );
  await assert.rejects(service.findOne(userId, boardId), ForbiddenException);
  await assert.rejects(
    service.update(userId, boardId, { name: 'Updated' }),
    ForbiddenException,
  );
  await assert.rejects(service.remove(userId, boardId), ForbiddenException);
});

test('listing boards fails when the project does not exist', async () => {
  const { service } = createFixture({ groupExists: false });

  await assert.rejects(
    service.findAllByGroup(userId, groupId),
    NotFoundException,
  );
});

test('board details and updates return not found for missing boards', async () => {
  const { service } = createFixture({ boardExists: false });

  await assert.rejects(service.findOne(userId, boardId), NotFoundException);
  await assert.rejects(
    service.update(userId, boardId, { name: 'Updated' }),
    NotFoundException,
  );
});

test('board update rejects an empty patch', async () => {
  const { service } = createFixture();

  await assert.rejects(
    service.update(userId, boardId, {}),
    BadRequestException,
  );
});

test('board update returns not found if the board disappears before the write', async () => {
  const { service } = createFixture({ updateCount: 0 });
  await assert.rejects(
    service.update(userId, boardId, { name: 'Updated' }),
    NotFoundException,
  );
});

test('board update can clear the description', async () => {
  const { service, updateData } = createFixture();

  await service.update(userId, boardId, { description: null });

  assert.deepEqual(updateData, [{ description: null }]);
});

test('permission checks fetch only board identity and preserve read, write and manage restrictions', async () => {
  const viewer = createFixture({ role: GroupRole.VIEWER });
  assert.deepEqual(await viewer.service.assertAccess(userId, boardId), { id: boardId, groupId });
  assert.deepEqual(viewer.boardSelects, [{ id: true, groupId: true }]);
  await assert.rejects(viewer.service.assertAccess(userId, boardId, 'write'), ForbiddenException);
  await assert.rejects(viewer.service.assertAccess(userId, boardId, 'manage'), ForbiddenException);
  const member = createFixture({ role: GroupRole.MEMBER });
  await member.service.assertAccess(userId, boardId, 'write');
  await assert.rejects(member.service.assertAccess(userId, boardId, 'manage'), ForbiddenException);
  const owner = createFixture({ role: GroupRole.OWNER });
  await owner.service.assertAccess(userId, boardId, 'manage');
  await assert.rejects(createFixture({ isMember: false }).service.assertAccess(userId, boardId), ForbiddenException);
  await assert.rejects(createFixture({ boardExists: false }).service.assertAccess(userId, boardId), NotFoundException);
});
