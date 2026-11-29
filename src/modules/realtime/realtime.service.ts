import { Injectable, Logger } from '@nestjs/common';
import type { Namespace } from 'socket.io';
import { boardRoomName } from './realtime.constants.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { RealtimeActor, RealtimeSocketData } from './realtime.types.js';

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private server: Namespace | undefined;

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

  async emitToBoard(
    boardId: string,
    event: string,
    payload: unknown,
  ): Promise<void> {
    if (!this.server) return;
    try {
      const room = boardRoomName(boardId);
      const sockets = await this.server.in(room).fetchSockets();
      if (!sockets.length) return;

      const recipients = sockets.map((socket) => socket.data as RealtimeSocketData);
      const [active, memberships] = await Promise.all([
        this.activeSessionIds([...new Set(recipients.map(({ sessionId }) => sessionId))]),
        this.prisma.membership.findMany({
          where: {
            userId: { in: [...new Set(recipients.map(({ userId }) => userId))] },
            group: { boards: { some: { id: boardId } } },
          },
          select: { userId: true },
        }),
      ]);
      const members = new Set(memberships.map(({ userId }) => userId));
      await Promise.all(sockets.map(async (socket) => {
        const data = socket.data as RealtimeSocketData;
        if (data.expiresAt <= Date.now() || !active.has(data.sessionId)) {
          socket.disconnect(true);
        } else if (!members.has(data.userId)) {
          await socket.leave(room);
        } else {
          socket.emit(event, payload);
        }
      }));
    } catch (error) {
      this.logger.error(
        `Không thể phát realtime event ${event} cho board ${boardId}.`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  async emitWithActor(
    boardId: string,
    event: string,
    payload: Record<string, unknown>,
    actorId: string,
  ): Promise<void> {
    try {
      const actor = await this.prisma.user.findUnique({
        where: { id: actorId },
        select: { id: true, fullName: true, avatarUrl: true },
      });
      const realtimeActor: RealtimeActor | null = actor;
      await this.emitToBoard(boardId, event, {
        boardId,
        ...payload,
        actor: realtimeActor,
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.error(
        `Không thể chuẩn bị realtime event ${event} cho board ${boardId}.`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
