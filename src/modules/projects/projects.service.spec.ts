import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { BoardsService } from '../boards/boards.service.js';
import { GroupRole, Prisma } from '../../generated/prisma/client.js';
import type { SecretCipher } from '../../common/crypto/secret-cipher.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ProjectsService } from './projects.service.js';

const groupId = 'c492431d-8a3c-4c26-b826-67eacfed43e8';
const actorId = '8c19f71f-938f-437e-9f4d-6d3fab6d8105';
const targetUserId = 'c41b03cf-a7c2-497d-86dc-9a9f43976077';
const membershipId = 'd518a5f8-f04a-4136-9a81-28af50d35ec9';
const tagId = '8e7c21cb-65df-4c79-893b-55caab65049e';

test('creates a blank project and its board without a GitHub connection', async () => {
  const project = { id: groupId, name: 'New project', description: null, githubRepositoryName: null };
  const tx = {
    group: {
      create: async ({ data }: { data: unknown }) => {
        assert.deepEqual(data, { name: project.name, description: null });
        return project;
      },
    },
    membership: {
      create: async ({ data }: { data: unknown }) => {
        assert.deepEqual(data, { groupId, userId: actorId, role: GroupRole.OWNER });
      },
    },
  };
  const prisma = {
    $transaction: async <T>(run: (transaction: typeof tx) => Promise<T>) => run(tx),
  } as unknown as PrismaService;
  const createInTransaction = test.mock.fn(async () => undefined);
  const boards = { createInTransaction } as unknown as BoardsService;
  const service = new ProjectsService(prisma, {} as SecretCipher, {} as ConfigService, boards);

  const result = await service.createProject(actorId, { name: project.name, description: null, blank: true });

  assert.deepEqual(result, { ...project, role: GroupRole.OWNER });
  assert.equal(createInTransaction.mock.callCount(), 1);
  assert.deepEqual(createInTransaction.mock.calls[0].arguments, [tx, actorId, groupId, 'Kanban', 'blank']);
});

type AssignmentData = {
  groupId: string;
  membershipId: string;
  tagId: string;
};

type FixtureOptions = {
  actorRole?: GroupRole;
  targetRole?: GroupRole;
  tagGroupId?: string | null;
  alreadyAssigned?: boolean;
};

test('owner can create, assign and unassign a project-specific tag', async () => {
  const tag = { id: tagId, name: 'Thiết kế nội dung', color: '#1255aa' };
  const assignments: AssignmentData[] = [];
  let created = false;
  let actorRole: GroupRole = GroupRole.OWNER;
  const group = { findUnique: async () => ({ id: groupId }) };
  const membership = {
    findUnique: async ({ where }: { where: { groupId_userId: { userId: string } } }) =>
      where.groupId_userId.userId === actorId ? { role: actorRole } : { id: membershipId, role: GroupRole.MEMBER },
  };
  const groupTag = {
    create: async ({ data }: { data: { name: string; normalizedName: string; groupId: string } }) => {
      assert.equal(data.groupId, groupId);
      assert.equal(data.normalizedName, 'thiết kế nội dung');
      created = true;
      return tag;
    },
    findMany: async ({ where }: { where: { groupId: string } }) =>
      created && where.groupId === groupId
        ? [{ ...tag, _count: { assignments: assignments.length } }]
        : [],
    count: async ({ where }: { where: { groupId: string; id: { in: string[] } } }) =>
      Number(created && where.groupId === groupId && where.id.in.includes(tag.id)),
  };
  const groupMembershipTag = {
    findMany: async () => assignments.map((assignment) => ({ ...assignment, tag })),
    createMany: async ({ data }: { data: AssignmentData[] }) => { assignments.push(...data); },
    deleteMany: async () => { assignments.length = 0; },
  };
  const tx = { group, membership, groupTag, groupMembershipTag };
  const prisma = { ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx) };
  const service = new ProjectsService(prisma as unknown as PrismaService, {} as SecretCipher, {} as ConfigService, {} as BoardsService);

  assert.deepEqual(await service.listTags(actorId, groupId), []);
  assert.deepEqual(await service.createTag(actorId, groupId, tag), { ...tag, memberCount: 0 });
  assert.deepEqual(await service.setMemberTags(actorId, groupId, targetUserId, [tag.id]), { userId: targetUserId, tags: [tag] });
  assert.deepEqual((await service.listTags(actorId, groupId)).find(({ id }) => id === tag.id), { ...tag, memberCount: 1 });
  await assert.rejects(
    service.setMemberTags(actorId, groupId, targetUserId, ['f6c3447d-61a7-4af3-b724-aeec501a8112']),
    BadRequestException,
  );
  assert.deepEqual(await service.setMemberTags(actorId, groupId, targetUserId, []), { userId: targetUserId, tags: [] });
  actorRole = GroupRole.MEMBER;
  await assert.rejects(service.createTag(actorId, groupId, tag), ForbiddenException);
});

function createFixture(options: FixtureOptions = {}) {
  const actorRole = options.actorRole ?? GroupRole.OWNER;
  const targetRole = options.targetRole ?? GroupRole.MEMBER;
  const tagGroupId =
    options.tagGroupId === undefined ? groupId : options.tagGroupId;
  const createdAssignments: AssignmentData[] = [];

  const transaction = {
    group: {
      findUnique: async () => ({ id: groupId }),
    },
    membership: {
      findUnique: async ({
        where,
      }: {
        where: { groupId_userId: { userId: string } };
      }) =>
        where.groupId_userId.userId === actorId
          ? { role: actorRole }
          : { id: membershipId, role: targetRole },
    },
    groupTag: {
      findUnique: async () =>
        tagGroupId === null ? null : { groupId: tagGroupId, name: 'Backend' },
    },
    groupMembershipTag: {
      findUnique: async () =>
        options.alreadyAssigned ? { groupId, membershipId, tagId } : null,
      create: async ({ data }: { data: AssignmentData }) => {
        createdAssignments.push(data);
        return data;
      },
      findMany: async () =>
        createdAssignments.map(() => ({
          tag: { id: tagId, name: 'Backend', color: '#3B82F6' },
        })),
    },
  };

  const prisma = {
    $transaction: <T>(callback: (tx: Prisma.TransactionClient) => Promise<T>) =>
      callback(transaction as unknown as Prisma.TransactionClient),
  } as unknown as PrismaService;

  return {
    service: new ProjectsService(prisma, {} as SecretCipher, {} as ConfigService, {} as BoardsService),
    createdAssignments,
  };
}

test('owner assigns a tag to a member in the same group', async () => {
  const { service, createdAssignments } = createFixture();

  const result = await service.assignTag(actorId, groupId, targetUserId, tagId);

  assert.deepEqual(createdAssignments, [{ groupId, membershipId, tagId }]);
  assert.deepEqual(result, {
    userId: targetUserId,
    tags: [{ id: tagId, name: 'Backend', color: '#3B82F6' }],
  });
});

test('saving labels rejects a value that is not a valid tag ID', async () => {
  const { service } = createFixture();
  await assert.rejects(
    service.setMemberTags(actorId, groupId, targetUserId, ['Tự đặt tên']),
    BadRequestException,
  );
});

test('group members cannot assign tags', async () => {
  const { service, createdAssignments } = createFixture({
    actorRole: GroupRole.MEMBER,
  });

  await assert.rejects(
    service.assignTag(actorId, groupId, targetUserId, tagId),
    ForbiddenException,
  );
  assert.equal(createdAssignments.length, 0);
});

test('viewers cannot assign tags to members', async () => {
  const { service, createdAssignments } = createFixture({
    actorRole: GroupRole.VIEWER,
    targetRole: GroupRole.MEMBER,
  });

  await assert.rejects(
    service.assignTag(actorId, groupId, targetUserId, tagId),
    ForbiddenException,
  );
  assert.equal(createdAssignments.length, 0);
});

test('tags from another group cannot be assigned', async () => {
  const { service, createdAssignments } = createFixture({
    tagGroupId: '4adf98cb-2181-47de-a7f5-73d2f5504300',
  });

  await assert.rejects(
    service.assignTag(actorId, groupId, targetUserId, tagId),
    BadRequestException,
  );
  assert.equal(createdAssignments.length, 0);
});

test('duplicate tag assignments return a conflict', async () => {
  const { service, createdAssignments } = createFixture({
    alreadyAssigned: true,
  });

  await assert.rejects(
    service.assignTag(actorId, groupId, targetUserId, tagId),
    ConflictException,
  );
  assert.equal(createdAssignments.length, 0);
});
