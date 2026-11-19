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
  const makeSocket = (tab: string, userId: string, sessionId: string) => ({
    data: { userId, sessionId, expiresAt: Date.now() + 60_000 },
    emit: () => delivered.push(tab),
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
    authSession: { findMany: async () => [{ id: 'active' }, { id: 'still signed in' }] },
    membership: {
      findMany: async ({ where }: { where: object }) => {
        assert.deepEqual(where, {
          userId: { in: ['member', 'removed'] },
          group: { boards: { some: { id: boardId } } },
        });
        return [{ userId: 'member' }];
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

  await service.emitToBoard(boardId, 'board:task:updated', { boardId });

  assert.deepEqual(delivered, ['member tab 1', 'member tab 2']);
  assert.deepEqual(left, ['removed tab']);
  assert.deepEqual(disconnected, ['revoked tab']);
});
