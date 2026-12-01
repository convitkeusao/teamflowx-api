import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Namespace } from 'socket.io';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { boardRoomName } from './realtime.constants.js';
import { RealtimeService } from './realtime.service.js';

test('board events reach both tabs of current members but exclude removed members and revoked sessions', async () => {
  const boardId = 'board';
  const room = boardRoomName(boardId);
  const delivered: string[] = [];
  const left: string[] = [];
  const disconnected: string[] = [];
  const emittedEvents: string[] = [];
  let sessionReads = 0;
  let membershipReads = 0;
  let actorReads = 0;
  const makeSocket = (tab: string, userId: string, sessionId: string) => ({
    data: { userId, sessionId, expiresAt: Date.now() + 60_000 },
    rooms: new Set([room]),
    emit: (event: string) => {
      delivered.push(tab);
      emittedEvents.push(event);
    },
    leave: async (requestedRoom: string) => {
      assert.equal(requestedRoom, room);
      left.push(tab);
    },
    disconnect: () => disconnected.push(tab),
  });
  const sockets = [
    makeSocket('member tab 1', 'member', 'active'),
    makeSocket('member tab 2', 'member', 'active'),
    makeSocket('removed tab', 'removed', 'still signed in'),
    makeSocket('revoked tab', 'member', 'revoked'),
  ];
  const prisma = {
    authSession: { findMany: async () => {
      sessionReads++;
      return [{ id: 'active' }, { id: 'still signed in' }];
    } },
    membership: {
      findMany: async ({ where }: { where: object }) => {
        membershipReads++;
        assert.deepEqual(where, {
          userId: { in: ['member', 'removed'] },
          group: { boards: { some: { id: boardId } } },
        });
        return [{ userId: 'member' }];
      },
    },
    user: {
      findMany: async ({ where }: { where: object }) => {
        actorReads++;
        assert.deepEqual(where, { id: { in: ['member'] } });
        return [{ id: 'member', fullName: 'Member', avatarUrl: null }];
      },
    },
  } as unknown as PrismaService;
  const server = {
    in(requestedRoom: string) {
      assert.equal(requestedRoom, room);
      return { fetchSockets: async () => sockets };
    },
  } as unknown as Namespace;
  const service = new RealtimeService(prisma);
  service.setServer(server);

  await Promise.all([
    service.emitToBoard(boardId, 'board:task:updated', { boardId }),
    service.emitWithActor(boardId, 'board:task:moved', {}, 'member'),
    service.emitWithActor(boardId, 'board:task:reordered', {}, 'member'),
  ]);

  assert.deepEqual(delivered, [
    'member tab 1', 'member tab 1', 'member tab 1',
    'member tab 2', 'member tab 2', 'member tab 2',
  ]);
  const sequence = ['board:task:updated', 'board:task:moved', 'board:task:reordered'];
  assert.deepEqual(emittedEvents, [...sequence, ...sequence]);
  assert.deepEqual([sessionReads, membershipReads, actorReads], [1, 1, 1]);
  assert.deepEqual(left, ['removed tab']);
  assert.deepEqual(disconnected, ['revoked tab']);
});

test('empty rooms skip database reads', async () => {
  let roomChecks = 0;
  let databaseReads = 0;
  const prisma = new Proxy({}, {
    get: () => {
      databaseReads++;
      throw new Error('Unexpected database read');
    },
  }) as PrismaService;
  const service = new RealtimeService(prisma);
  service.setServer({
    in: () => ({
      fetchSockets: async () => {
        roomChecks++;
        return [];
      },
    }),
  } as unknown as Namespace);
  await service.emitWithActor('empty', 'board:task:updated', {}, 'member');
  assert.equal(roomChecks, 1);
  assert.equal(databaseReads, 0);
});

test('a slow revocation scan does not start a second database query', async () => {
  let reads = 0;
  let disconnected = 0;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const prisma = {
    authSession: { findMany: async () => {
      reads++;
      await pending;
      return [];
    } },
  } as unknown as PrismaService;
  const service = new RealtimeService(prisma);
  service.setServer({
    sockets: new Map([['socket', {
      data: { sessionId: 'session' },
      disconnect: () => { disconnected++; },
    }]]),
  } as unknown as Namespace);

  const first = service.disconnectRevokedSessions();
  await service.disconnectRevokedSessions();
  assert.equal(reads, 1);
  release();
  await first;
  assert.equal(disconnected, 1);
  await service.disconnectRevokedSessions();
  assert.equal(reads, 2);
});
