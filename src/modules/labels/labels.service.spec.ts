import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { BoardsService } from '../boards/boards.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateBoardLabelDto } from './dto/create-board-label.dto.js';
import { UpdateBoardLabelDto } from './dto/update-board-label.dto.js';
import { LabelsService } from './labels.service.js';

const userId = '8c19f71f-938f-437e-9f4d-6d3fab6d8105';
const boardId = 'c41b03cf-a7c2-497d-86dc-9a9f43976077';
const labelId = '8d5d98cf-df3f-4f20-8ded-78c9c1eaa1a0';

type LabelRecord = {
  id: string;
  boardId: string;
  name: string;
  color: string;
  createdAt: Date;
  updatedAt: Date;
};

type FixtureOptions = {
  hasBoardAccess?: boolean;
  labelExists?: boolean;
  createError?: unknown;
  updateError?: unknown;
};

function createFixture(options: FixtureOptions = {}) {
  const timestamp = new Date('2026-11-20T00:00:00.000Z');
  const labels: LabelRecord[] = [
    {
      id: labelId,
      boardId,
      name: 'Frontend',
      color: '#3B82F6',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'd3591b39-9b82-43dc-af4a-0ef10dd27a77',
      boardId,
      name: 'Urgent',
      color: '#EF4444',
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
  const createData: Record<string, unknown>[] = [];
  const updateData: Record<string, unknown>[] = [];
  const deleteWhere: unknown[] = [];
  const listArgs: unknown[] = [];
  let boardAccessChecks = 0;

  const transaction = {
    boardActivity: { create: async () => undefined },
    boardLabel: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        createData.push(data);
        if (options.createError) {
          throw options.createError;
        }
        return {
          ...labels[0],
          boardId: data.boardId as string,
          name: data.name as string,
          color: (data.color as string | undefined) ?? '#64748B',
        };
      },
      findMany: async (args: unknown) => {
        listArgs.push(args);
        return [...labels].sort((left, right) =>
          left.name.localeCompare(right.name),
        );
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const label = labels.find(({ id }) => id === where.id);
        return options.labelExists === false || !label ? null : { ...label };
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const label = labels.find(({ id }) => id === where.id);
        if (!label) {
          throw new Error('Expected label fixture to exist.');
        }
        return label;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; boardId: string };
        data: Record<string, unknown>;
      }) => {
        updateData.push(data);
        if (options.updateError) {
          throw options.updateError;
        }
        const label = labels.find(
          (item) => item.id === where.id && item.boardId === where.boardId,
        );
        if (!label) {
          return { count: 0 };
        }
        Object.assign(label, data);
        return { count: 1 };
      },
      deleteMany: async ({ where }: { where: { id: string } }) => {
        deleteWhere.push(where);
        const index = labels.findIndex(({ id }) => id === where.id);
        if (index < 0) {
          return { count: 0 };
        }
        labels.splice(index, 1);
        return { count: 1 };
      },
    },
  };
  const prisma = {
    ...transaction,
    $transaction: async <T>(
      callback: (tx: Prisma.TransactionClient) => Promise<T>,
    ) => callback(transaction as unknown as Prisma.TransactionClient),
  } as unknown as PrismaService;

  const boardsService = {
    findOne: async () => {
      boardAccessChecks++;
      if (options.hasBoardAccess === false) {
        throw new ForbiddenException('Not a group member.');
      }
      return { id: boardId };
    },
  } as unknown as BoardsService;
  boardsService.assertAccess = boardsService.findOne;

  return {
    service: new LabelsService(prisma, boardsService),
    labels,
    createData,
    updateData,
    deleteWhere,
    listArgs,
    getBoardAccessChecks: () => boardAccessChecks,
  };
}

function uniqueConstraintError() {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: '7.10.1',
  });
}

test('create trims the name and uses the schema color default', async () => {
  const { service, createData, getBoardAccessChecks } = createFixture();

  const result = await service.create(userId, boardId, {
    name: '  Frontend  ',
  } as CreateBoardLabelDto);

  assert.deepEqual(createData, [
    { boardId, name: 'Frontend', color: undefined },
  ]);
  assert.equal(result.name, 'Frontend');
  assert.equal(result.color, '#64748B');
  assert.equal(getBoardAccessChecks(), 1);
});

test('list returns labels alphabetically after checking board access', async () => {
  const { service, listArgs } = createFixture();

  const result = await service.findAll(userId, boardId);

  assert.deepEqual(
    result.map(({ name }) => name),
    ['Frontend', 'Urgent'],
  );
  assert.deepEqual(listArgs, [
    {
      where: { boardId },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        boardId: true,
        name: true,
        color: true,
        createdAt: true,
        updatedAt: true,
      },
    },
  ]);
});

test('update applies partial data and maps duplicate names to conflict', async () => {
  const fixture = createFixture();
  const updated = await fixture.service.update(userId, labelId, {
    color: '#6366F1',
  } as UpdateBoardLabelDto);

  assert.deepEqual(fixture.updateData, [{ color: '#6366F1' }]);
  assert.equal(updated.name, 'Frontend');
  assert.equal(updated.color, '#6366F1');

  const duplicateFixture = createFixture({
    updateError: uniqueConstraintError(),
  });
  await assert.rejects(
    duplicateFixture.service.update(userId, labelId, {
      name: 'Urgent',
    } as UpdateBoardLabelDto),
    ConflictException,
  );
});

test('create maps duplicate names to conflict', async () => {
  const { service } = createFixture({ createError: uniqueConstraintError() });

  await assert.rejects(
    service.create(userId, boardId, {
      name: 'Frontend',
    } as CreateBoardLabelDto),
    ConflictException,
  );
});

test('delete removes the label and rejects missing labels', async () => {
  const { service, labels, deleteWhere } = createFixture();

  const result = await service.remove(userId, labelId);

  assert.deepEqual(result, { message: 'Đã xóa label.' });
  assert.deepEqual(deleteWhere, [{ id: labelId, boardId }]);
  assert.equal(
    labels.some(({ id }) => id === labelId),
    false,
  );

  const missingFixture = createFixture({ labelExists: false });
  await assert.rejects(
    missingFixture.service.remove(userId, labelId),
    NotFoundException,
  );
});

test('board labels cannot be accessed by non-members', async () => {
  const { service, createData, getBoardAccessChecks } = createFixture({
    hasBoardAccess: false,
  });

  await assert.rejects(
    service.create(userId, boardId, {
      name: 'Frontend',
    } as CreateBoardLabelDto),
    ForbiddenException,
  );
  assert.deepEqual(createData, []);
  assert.equal(getBoardAccessChecks(), 1);
});
