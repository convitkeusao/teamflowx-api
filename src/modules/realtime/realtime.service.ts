import { Injectable, Logger } from '@nestjs/common';
import type { Namespace } from 'socket.io';
import { boardRoomName } from './realtime.constants.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { RealtimeActor, RealtimeSocketData } from './realtime.types.js';

const BOARD_EMIT_WINDOW_MS = 20;

type BoardEvent = {
  event: string;
  payload: unknown;
  actorId?: string;
  timestamp?: string;
  done: () => void;
};

type BoardQueue = { events: BoardEvent[]; flushing: boolean };

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private server: Namespace | undefined;
  private readonly boardQueues = new Map<string, BoardQueue>();

  constructor(private readonly prisma: PrismaService) {}

  setServer(server: Namespace): void {
    this.server = server;
  }

  async activeSessionIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const sessions = await this.prisma.authSession.findMany({
      where: {
        id: { in: ids },
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    return new Set(sessions.map(({ id }) => id));
  }

  async disconnectRevokedSessions(): Promise<void> {
    if (!this.server) return;
    const sockets = [...this.server.sockets.values()].filter(
      (socket) => (socket.data as Partial<RealtimeSocketData>).sessionId,
    );
    try {
      const active = await this.activeSessionIds([
        ...new Set(
          sockets.map(
            (socket) => (socket.data as RealtimeSocketData).sessionId,
          ),
        ),
      ]);
      for (const socket of sockets) {
        if (!active.has((socket.data as RealtimeSocketData).sessionId))
          socket.disconnect(true);
      }
    } catch (error) {
      this.logger.error('Could not check realtime sessions.', error);
    }
  }

  emitToBoard(
    boardId: string,
    event: string,
    payload: unknown,
  ): Promise<void> {
    return this.enqueue(boardId, { event, payload });
  }

  emitWithActor(
    boardId: string,
    event: string,
    payload: Record<string, unknown>,
    actorId: string,
  ): Promise<void> {
    return this.enqueue(boardId, {
      event,
      payload: { boardId, ...payload },
      actorId,
      timestamp: new Date().toISOString(),
    });
  }

  private enqueue(boardId: string, event: Omit<BoardEvent, 'done'>): Promise<void> {
    if (!this.server) return Promise.resolve();
    let queue = this.boardQueues.get(boardId);
    if (!queue) {
      queue = { events: [], flushing: false };
      this.boardQueues.set(boardId, queue);
    }
    const pending = queue;
    return new Promise((done) => {
      pending.events.push({ ...event, done });
      if (!pending.flushing) this.scheduleFlush(boardId, pending);
    });
  }

  private scheduleFlush(boardId: string, queue: BoardQueue): void {
    queue.flushing = true;
    setTimeout(() => void this.flush(boardId, queue), BOARD_EMIT_WINDOW_MS);
  }

  private async flush(boardId: string, queue: BoardQueue): Promise<void> {
    const events = queue.events.splice(0);
    try {
      if (!this.server) return;
      const room = boardRoomName(boardId);
      const sockets = await this.server.in(room).fetchSockets();
      if (!sockets.length) return;

      const recipients = sockets.map((socket) => socket.data as RealtimeSocketData);
      const actorIds = [...new Set(events.flatMap(({ actorId }) => actorId ? [actorId] : []))];
      const [active, memberships, actors] = await Promise.all([
        this.activeSessionIds([...new Set(recipients.map(({ sessionId }) => sessionId))]),
        this.prisma.membership.findMany({
          where: {
            userId: { in: [...new Set(recipients.map(({ userId }) => userId))] },
            group: { boards: { some: { id: boardId } } },
          },
          select: { userId: true },
        }),
        actorIds.length === 0 ? [] : this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, fullName: true, avatarUrl: true },
        }),
      ]);
      const members = new Set(memberships.map(({ userId }) => userId));
      const actorById = new Map<string, RealtimeActor>(actors.map((actor) => [actor.id, actor]));
      const messages = events.map(({ event, payload, actorId, timestamp }) => ({
        event,
        payload: actorId ? {
          ...(payload as Record<string, unknown>),
          actor: actorById.get(actorId) ?? null,
          timestamp,
        } : payload,
      }));
      await Promise.all(sockets.map(async (socket) => {
        if (!socket.rooms.has(room)) return;
        const data = socket.data as RealtimeSocketData;
        if (data.expiresAt <= Date.now() || !active.has(data.sessionId)) {
          socket.disconnect(true);
        } else if (!members.has(data.userId)) {
          await socket.leave(room);
        } else {
          for (const message of messages) socket.emit(message.event, message.payload);
        }
      }));
    } catch (error) {
      this.logger.error(
        `Không thể phát realtime cho board ${boardId}.`,
        error instanceof Error ? error.stack : undefined,
      );
    } finally {
      for (const event of events) event.done();
      if (queue.events.length) this.scheduleFlush(boardId, queue);
      else this.boardQueues.delete(boardId);
    }
  }
}
