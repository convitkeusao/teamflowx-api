import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type ColumnStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { BoardsService } from '../boards/boards.service.js';
import { ColumnsService } from './columns.service.js';

const userId = '8c19f71f-938f-437e-9f4d-6d3fab6d8105';
const boardId = 'c492431d-8a3c-4c26-b826-67eacfed43e8';
const otherBoardId = '4adf98cb-2181-47de-a7f5-73d2f5504300';
const columnIds = [
  'c41b03cf-a7c2-497d-86dc-9a9f43976077',
  'd518a5f8-f04a-4136-9a81-28af50d35ec9',
  '8e7c21cb-65df-4c79-893b-55caab65049e',
  'f6c3447d-61a7-4af3-b724-aeec501a8112',
];

test('moving a divider preserves its ID and validates the destination task', async () => {
  const [source, destination] = columnIds;
  const taskId = '2021a382-6fc3-48cc-95e2-003f551672cb';
  const dividerId = '6095a812-36d4-4a70-a9de-01247da0dd16';
  const divider = { id: dividerId, columnId: source, afterTaskId: null as string | null };
  const transaction = {
    column: {
      findFirst: async ({ where }: { where: { id: string; boardId: string } }) =>
        where.boardId === boardId && columnIds.includes(where.id) ? { id: where.id } : null,
    },
    task: {
      findFirst: async ({ where }: { where: { id: string; columnId: string } }) =>
        where.id === taskId && where.columnId === destination ? { id: taskId } : null,
    },
    columnDivider: {
      updateManyAndReturn: async ({ where, data }: {
        where: { id: string; columnId: string; column: { boardId: string } };
        data: { columnId: string; afterTaskId: string | null };
      }) => {
        if (where.id !== divider.id || where.columnId !== divider.columnId || where.column.boardId !== boardId) return [];
        Object.assign(divider, data);
        return [{ ...divider }];
      },
    },
  };
  const prisma = {
    $transaction: (work: (tx: typeof transaction) => unknown) => work(transaction),
  } as unknown as PrismaService;
  const boards = { assertAccess: async () => undefined } as unknown as BoardsService;
  const service = new ColumnsService(prisma, boards);

  await assert.rejects(
    service.moveDivider(userId, boardId, source, dividerId, { destinationColumnId: source, afterTaskId: taskId }),
    BadRequestException,
  );
  assert.deepEqual(await service.moveDivider(userId, boardId, source, dividerId, {
    destinationColumnId: destination,
    afterTaskId: taskId,
  }), { id: dividerId, columnId: destination, afterTaskId: taskId });
  assert.equal((await service.moveDivider(userId, boardId, destination, dividerId, {
    destinationColumnId: destination,
    afterTaskId: null,
  })).afterTaskId, null);
});

type ColumnRecord = {
  id: string;
  boardId: string;
  name: string;
  position: number;
  status: ColumnStatus | null;
  createdAt: Date;
  updatedAt: Date;
};

type FixtureOptions = {
  columns?: ColumnRecord[];
  isMember?: boolean;
  boardExists?: boolean;
  columnsLocked?: boolean;
  taskCount?: number;
};

function makeColumn(id: string, position: number): ColumnRecord {
  const timestamp = new Date('2026-11-20T00:00:00.000Z');
  return {
    id,
    boardId,
    name: `Column ${position}`,
    position,
    status: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function createFixture(options: FixtureOptions = {}) {
  const columns = (options.columns ?? columnIds.map(makeColumn)).map(
    (column) => ({ ...column }),
  );
  const createData: Record<string, unknown>[] = [];
  const updateCalls: Array<{ where: unknown; data: unknown }> = [];
  const deleteCalls: unknown[] = [];
  let transactionCount = 0;

  const findMany = async ({
    where,
    orderBy,
    select,
  }: {
    where: { boardId: string };
    orderBy?: { position: 'asc' };
    select?: Record<string, unknown>;
  }) => {
    let result = columns
      .filter((column) => column.boardId === where.boardId)
      .map((column) => ({ ...column }));
    if (orderBy?.position === 'asc') {
      result = result.sort((left, right) => left.position - right.position);
    }
    if (select?.id === true && Object.keys(select).length === 1) {
      return result.map(({ id }) => ({ id }));
    }
    return result;
  };

  const findUnique = async ({
    where,
    select,
  }: {
    where: { id: string };
    select: Record<string, unknown>;
  }) => {
    const column = columns.find(({ id }) => id === where.id);
    if (!column) {
      return null;
    }
    return select.name === true
      ? { ...column }
      : { id: column.id, boardId: column.boardId };
  };

  const updateMany = async ({
    where,
    data,
  }: {
    where: { id: string; boardId: string };
    data: Record<string, unknown>;
  }) => {
    updateCalls.push({ where, data });
    const column = columns.find(
      (item) => item.id === where.id && item.boardId === where.boardId,
    );
    if (!column) {
      return { count: 0 };
    }
    if (typeof data.name === 'string') {
      column.name = data.name;
    }
    if (typeof data.position === 'number') {
      column.position = data.position;
    }
    if (data.status !== undefined) column.status = data.status as ColumnStatus | null;
    return { count: 1 };
  };

  const transaction = {
    $queryRaw: async () => [{ columnsLocked: options.columnsLocked ?? false }],
    boardActivity: { create: async () => undefined },
    task: { count: async () => options.taskCount ?? 0 },
    column: {
      aggregate: async ({ where }: { where: { boardId: string } }) => {
        const positions = columns
          .filter((column) => column.boardId === where.boardId)
          .map(({ position }) => position);
        return {
          _max: { position: positions.length ? Math.max(...positions) : null },
        };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        createData.push(data);
        const created = {
          id: columnIds[0],
          boardId: data.boardId as string,
          name: data.name as string,
          position: data.position as number,
          status: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        columns.push(created);
        return created;
      },
      deleteMany: async ({
        where,
      }: {
        where: { id: string; boardId: string };
      }) => {
        deleteCalls.push(where);
        const index = columns.findIndex(
          (item) => item.id === where.id && item.boardId === where.boardId,
        );
        if (index === -1) {
          return { count: 0 };
        }
        columns.splice(index, 1);
        return { count: 1 };
      },
      findMany,
      findUnique,
      updateMany,
    },
  };

  const prisma = {
    $transaction: async <T>(
      callback: (tx: Prisma.TransactionClient) => Promise<T>,
    ) => {
      transactionCount++;
      return callback(transaction as unknown as Prisma.TransactionClient);
    },
    column: {
      findMany,
      findUnique,
      updateMany,
    },
  } as unknown as PrismaService;

  const boardsService = {
    findOne: async (_actorId: string, requestedBoardId: string) => {
      if (options.boardExists === false || requestedBoardId !== boardId) {
        throw new NotFoundException('Không tìm thấy board.');
      }
      if (options.isMember === false) {
        throw new ForbiddenException('Không phải thành viên nhóm.');
      }
      return { id: boardId };
    },
  } as unknown as BoardsService;
  boardsService.assertAccess = boardsService.findOne;

  return {
    service: new ColumnsService(prisma, boardsService),
    columns,
    createData,
    updateCalls,
    deleteCalls,
    getTransactionCount: () => transactionCount,
  };
}

test('group member creates a column at the next position in a transaction', async () => {
  const { service, createData, getTransactionCount } = createFixture({
    columns: [makeColumn(columnIds[0], 0), makeColumn(columnIds[1], 1)],
  });

  const created = await service.create(userId, boardId, { name: 'Blocked' });

  assert.deepEqual(createData, [{ boardId, name: 'Blocked', position: 2 }]);
  assert.equal(created.name, 'Blocked');
  assert.equal(created.position, 2);
  assert.equal(getTransactionCount(), 1);
});

test('the first manually created column receives position zero', async () => {
  const { service, createData } = createFixture({ columns: [] });

  await service.create(userId, boardId, { name: 'Backlog' });

  assert.equal(createData[0].position, 0);
});

test('columns are listed in ascending position order', async () => {
  const shuffled = [
    makeColumn(columnIds[2], 2),
    makeColumn(columnIds[0], 0),
    makeColumn(columnIds[1], 1),
  ];
  const { service } = createFixture({ columns: shuffled });

  const result = await service.findAll(userId, boardId);

  assert.deepEqual(
    result.map(({ id, position }) => ({ id, position })),
    [
      { id: columnIds[0], position: 0 },
      { id: columnIds[1], position: 1 },
      { id: columnIds[2], position: 2 },
    ],
  );
});

test('group member updates a column name without changing its board or position', async () => {
  const { service, columns, updateCalls } = createFixture();

  const updated = await service.update(userId, columnIds[1], {
    name: 'Development',
  });

  assert.equal(updated.name, 'Development');
  assert.equal(columns[1].boardId, boardId);
  assert.equal(columns[1].position, 1);
  assert.deepEqual(updateCalls[0].data, { name: 'Development' });
});

test('column status can be changed and reset without renaming the column', async () => {
  const { service, updateCalls } = createFixture();
  const columnId = columnIds[1];
  assert.equal((await service.update(userId, columnId, { status: 'done' }, boardId)).status, 'done');
  const reset = await service.update(userId, columnId, { status: null }, boardId);
  assert.equal(reset.status, null);
  assert.equal(reset.name, 'Column 1');
  assert.deepEqual(updateCalls.map(({ data }) => data), [{ status: 'done' }, { status: null }]);
});

test('deleting a column compacts the remaining positions', async () => {
  const { service, columns, getTransactionCount } = createFixture();

  const result = await service.remove(userId, columnIds[1]);

  assert.deepEqual(
    result.columns.map(({ id, position }) => ({ id, position })),
    [
      { id: columnIds[0], position: 0 },
      { id: columnIds[2], position: 1 },
      { id: columnIds[3], position: 2 },
    ],
  );
  assert.equal(columns.length, 3);
  assert.equal(getTransactionCount(), 1);
});

test('deleting a column refuses to cascade-delete its tasks', async () => {
  const { service, deleteCalls } = createFixture({ taskCount: 1 });
  await assert.rejects(service.remove(userId, columnIds[1], boardId), ConflictException);
  assert.deepEqual(deleteCalls, []);
});

test('reordering updates every board column to the requested sequential position', async () => {
  const { service, getTransactionCount } = createFixture();
  const requestedOrder = [
    columnIds[3],
    columnIds[1],
    columnIds[0],
    columnIds[2],
  ];

  const result = await service.reorder(userId, boardId, {
    columnIds: requestedOrder,
  });

  assert.deepEqual(
    result.map(({ id, position }) => ({ id, position })),
    requestedOrder.map((id, position) => ({ id, position })),
  );
  assert.equal(getTransactionCount(), 1);
});

test('reordering rejects duplicate, incomplete, and foreign-board IDs', async () => {
  const { service, updateCalls } = createFixture();

  await assert.rejects(
    service.reorder(userId, boardId, {
      columnIds: [columnIds[0], columnIds[0], columnIds[2], columnIds[3]],
    }),
    BadRequestException,
  );
  await assert.rejects(
    service.reorder(userId, boardId, {
      columnIds: [columnIds[0], columnIds[1]],
    }),
    BadRequestException,
  );
  await assert.rejects(
    service.reorder(userId, boardId, {
      columnIds: [columnIds[0], columnIds[1], columnIds[2], otherBoardId],
    }),
    BadRequestException,
  );
  assert.deepEqual(updateCalls, []);
});

test('rejects column reordering when the board layout is locked', async () => {
  const { service, updateCalls } = createFixture({ columnsLocked: true });
  await assert.rejects(service.reorder(userId, boardId, { columnIds: [...columnIds].reverse() }), ConflictException);
  assert.deepEqual(updateCalls, []);
});

test('non-members cannot access a board column', async () => {
  const { service } = createFixture({ isMember: false });

  await assert.rejects(service.findAll(userId, boardId), ForbiddenException);
  await assert.rejects(
    service.create(userId, boardId, { name: 'Blocked' }),
    ForbiddenException,
  );
});

test('update and delete return not found for missing columns', async () => {
  const { service } = createFixture({ columns: [] });

  await assert.rejects(
    service.update(userId, columnIds[0], { name: 'Updated' }),
    NotFoundException,
  );
  await assert.rejects(service.remove(userId, columnIds[0]), NotFoundException);
});
