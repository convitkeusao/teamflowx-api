import 'reflect-metadata';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Module, UnauthorizedException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ACCESS_COOKIE_NAME } from '../auth/auth.constants.js';
import { JwtStrategy } from '../auth/strategies/jwt.strategy.js';
import { RealtimeGateway } from './realtime.gateway.js';
import { RealtimeService } from './realtime.service.js';

const NodeWebSocket = WebSocket as unknown as new (
  url: string,
  options: { headers: Record<string, string> },
) => WebSocket;

test('gateway accepts WebSocket cookie auth and authorized room join while rejecting polling and foreign origins', async (t) => {
  const frontend = 'https://app.example.test';
  const oldFrontend = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = frontend;
  t.after(() => {
    if (oldFrontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = oldFrontend;
  });
  const boardId = 'ddbbf112-fec0-48a3-9821-3c1e71eef99a';
  const privateBoardId = 'ddbbf112-fec0-48a3-9821-3c1e71eef99b';
  const session = { id: 'user', sid: 'session', expiresAt: Date.now() + 60_000 };
  @Module({
    providers: [
      RealtimeGateway,
      RealtimeService,
      {
        provide: JwtStrategy,
        useValue: {
          validateAccessToken: (token: string) => {
            if (token !== 'test-access') throw new UnauthorizedException();
            return session;
          },
        },
      },
      {
        provide: PrismaService,
        useValue: {
          authSession: { findMany: async () => [{ id: session.sid }] },
          board: { findUnique: async ({ where }: { where: { id: string } }) => ({
            groupId: where.id === boardId ? 'group' : 'private',
          }) },
          membership: { findUnique: async ({ where }: {
            where: { groupId_userId: { groupId: string } };
          }) => where.groupId_userId.groupId === 'group' ? { id: 'membership' } : null },
        },
      },
    ],
  })
  class RealtimeTestModule {}

  const app = await NestFactory.create(RealtimeTestModule, { logger: false });
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const base = `127.0.0.1:${port}/socket.io/?EIO=4&transport=`;
  const polling = await fetch(`http://${base}polling`, { headers: { origin: frontend } });
  assert.equal(polling.status, 400);
  await polling.arrayBuffer();

  const blocked = new NodeWebSocket(`ws://${base}websocket`, {
    headers: { origin: 'https://foreign.example.test', cookie: `${ACCESS_COOKIE_NAME}=test-access` },
  });
  await once(blocked, 'close', { signal: AbortSignal.timeout(3_000) });
  assert.equal(blocked.readyState, WebSocket.CLOSED);

  const socket = new NodeWebSocket(`ws://${base}websocket`, {
    headers: { origin: frontend, cookie: `${ACCESS_COOKIE_NAME}=test-access` },
  });
  try {
    const [allowed, denied, invalidAck, invalidEvent] = await new Promise<string[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Room join timed out')), 3_000);
      const received: string[] = [];
      socket.addEventListener('message', ({ data }: MessageEvent<string>) => {
        if (data.startsWith('0')) socket.send('40');
        if (data.startsWith('40')) {
          socket.send(`421["board:join",${JSON.stringify({ boardId })}]`);
        }
        if (data.startsWith('431')) {
          received.push(data);
          socket.send(`422["board:join",${JSON.stringify({ boardId: privateBoardId })}]`);
        }
        if (data.startsWith('432')) {
          received.push(data);
          socket.send('423["board:join",{"boardId":"invalid"}]');
        }
        if (data.startsWith('433')) {
          received.push(data);
          socket.send('42["board:leave",{"boardId":"invalid"}]');
        }
        if (data.startsWith('42["exception",')) {
          clearTimeout(timer);
          resolve([...received, data]);
        } else if (data.startsWith('44')) {
          clearTimeout(timer);
          reject(new Error('Socket authentication rejected'));
        }
      });
    });
    assert.deepEqual(JSON.parse(allowed.slice(3)), [{ success: true, boardId }]);
    assert.equal(JSON.parse(denied.slice(3))[0].success, false);
    assert.deepEqual(JSON.parse(invalidAck.slice(3)), [{ success: false, message: 'Board ID không hợp lệ.' }]);
    assert.deepEqual(JSON.parse(invalidEvent.slice(2)), ['exception', { status: 'error', message: 'Board ID không hợp lệ.' }]);
  } finally {
    socket.close();
    await once(socket, 'close', { signal: AbortSignal.timeout(3_000) });
  }
});
