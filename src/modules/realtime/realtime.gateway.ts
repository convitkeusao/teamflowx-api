import { ACCESS_COOKIE_NAME } from '../auth/auth.constants.js';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import {
  Logger,
  OnApplicationShutdown,
  UnauthorizedException,
  Injectable,
  UseFilters,
} from '@nestjs/common';
import type { Namespace, Socket } from 'socket.io';
import { Interval } from '@nestjs/schedule';
import { JwtStrategy } from '../auth/strategies/jwt.strategy.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { boardRoomName, REALTIME_EVENTS } from './realtime.constants.js';
import { RealtimeService } from './realtime.service.js';
import type { BoardReply, RealtimeSocketData } from './realtime.types.js';
import { RealtimeExceptionFilter } from './realtime-exception.filter.js';
import { shouldSamplePerformance } from '../../common/http/request-performance.js';

const AUTHENTICATION_REQUIRED = 'Realtime authentication required.';

function isAllowedRealtimeOrigin(
  origin: string | undefined,
  callback: (error: Error | null, allowed?: boolean) => void,
): void {
  const origins = (process.env.FRONTEND_URL ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

  if (origins.length > 0) {
    callback(null, typeof origin === 'string' && origins.includes(origin));
    return;
  }

  callback(null, process.env.NODE_ENV !== 'production');
}

@Injectable()
@UseFilters(RealtimeExceptionFilter)
@WebSocketGateway({
  namespace: '/',
  path: '/socket.io',
  transports: ['websocket'],
  allowRequest: (request, callback) =>
    isAllowedRealtimeOrigin(request.headers.origin, (error, allowed) =>
      callback(error?.message ?? null, allowed === true),
    ),
  cors: {
    origin: isAllowedRealtimeOrigin,
    credentials: true,
  },
})
export class RealtimeGateway
  implements
    OnGatewayInit<Namespace>,
    OnApplicationShutdown
{
  @WebSocketServer()
  server!: Namespace;

  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly pendingJoins = new WeakMap<Socket, Map<string, symbol>>();

  constructor(
    private readonly jwtStrategy: JwtStrategy,
    private readonly prisma: PrismaService,
    private readonly realtimeService: RealtimeService,
  ) {}

  afterInit(server: Namespace): void {
    this.realtimeService.setServer(server);
    server.use((client, next) => {
      const start = performance.now();
      const sampled = shouldSamplePerformance(Number(process.env.PERFORMANCE_SAMPLE_RATE));
      const report = (accepted: boolean) => {
        if (sampled) this.logger.log(JSON.stringify({
          event: 'realtime_handshake_performance',
          accepted,
          ms: performance.now() - start,
          connections: server.sockets.size,
        }));
      };
      void this.authenticate(client).then(
        () => { report(true); next(); },
        (error: unknown) => {
          report(false);
          if (!(error instanceof UnauthorizedException)) {
            this.logger.error('Realtime authentication failed', error instanceof Error ? error.stack : undefined);
          }
          next(new WsException(AUTHENTICATION_REQUIRED));
        },
      );
    });
    server.on('connection', (client) => {
      const { expiresAt } = client.data as RealtimeSocketData;
      const expiry = setTimeout(
        () => client.disconnect(true),
        Math.max(0, expiresAt - Date.now()),
      );
      client.once('disconnect', () => clearTimeout(expiry));
    });
  }

  private async authenticate(client: Socket): Promise<void> {
    const token = this.getAccessToken(client);
    if (!token) {
      throw new UnauthorizedException(AUTHENTICATION_REQUIRED);
    }
    const user = await this.jwtStrategy.validateAccessToken(token);
    client.data = {
      userId: user.id,
      sessionId: user.sid,
      expiresAt: user.expiresAt,
      boardIds: new Set<string>(),
    } satisfies RealtimeSocketData;
  }

  @SubscribeMessage(REALTIME_EVENTS.BOARD_JOIN)
  async joinBoard(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<BoardReply> {
    const data = this.getSocketData(client);
    const boardId = this.validateBoardPayload(payload);
    const pending = this.pendingJoins.get(client) ?? new Map<string, symbol>();
    this.pendingJoins.set(client, pending);
    const request = Symbol();
    pending.set(boardId, request);
    try {
      const [active, board] = await Promise.all([
        this.realtimeService.activeSessionIds([data.sessionId]),
        this.prisma.board.findUnique({ where: { id: boardId }, select: { groupId: true } }),
      ]);
      if (!active.has(data.sessionId)) {
        client.disconnect(true);
        throw new WsException('Realtime session is no longer active.');
      }
      if (!board) throw new WsException('Không tìm thấy board.');
      await this.requireBoardAccess(data.userId, board.groupId);
      if (!client.connected || pending.get(boardId) !== request) return { success: false };

      await client.join(boardRoomName(boardId));
      data.boardIds.add(boardId);
      return { success: true, boardId };
    } finally {
      if (pending.get(boardId) === request) pending.delete(boardId);
    }
  }

  @SubscribeMessage(REALTIME_EVENTS.BOARD_LEAVE)
  async leaveBoard(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<BoardReply> {
    const data = this.getSocketData(client);
    const boardId = this.validateBoardPayload(payload);
    this.pendingJoins.get(client)?.delete(boardId);
    await client.leave(boardRoomName(boardId));
    data.boardIds.delete(boardId);
    return { success: true, boardId };
  }

  onApplicationShutdown(): void {
    this.server?.disconnectSockets(true);
  }

  @Interval(5_000)
  async disconnectRevokedSessions(): Promise<void> {
    await this.realtimeService.disconnectRevokedSessions();
    if (this.server && shouldSamplePerformance(Number(process.env.PERFORMANCE_SAMPLE_RATE))) {
      this.logger.log(JSON.stringify({
        event: 'realtime_connections',
        connections: this.server.sockets.size,
      }));
    }
  }

  private getSocketData(client: Socket): RealtimeSocketData {
    const data = client.data as Partial<RealtimeSocketData>;
    if (
      !data.userId ||
      !data.sessionId ||
      !data.expiresAt ||
      data.expiresAt <= Date.now() ||
      !(data.boardIds instanceof Set)
    ) {
      throw new WsException(AUTHENTICATION_REQUIRED);
    }
    return data as RealtimeSocketData;
  }

  private validateBoardPayload(payload: unknown): string {
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('boardId' in payload) ||
      typeof payload.boardId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        payload.boardId,
      )
    ) {
      throw new WsException('Board ID không hợp lệ.');
    }
    return payload.boardId.toLowerCase();
  }

  private async requireBoardAccess(
    userId: string,
    groupId: string,
  ): Promise<void> {
    const membership = await this.prisma.membership.findUnique({
      where: {
        groupId_userId: {
          groupId,
          userId,
        },
      },
      select: { id: true },
    });
    if (!membership) {
      throw new WsException(
        'Bạn không phải thành viên của project chứa board.',
      );
    }
  }

  private getAccessToken(client: Socket): string | null {
    const authorization = client.handshake.headers.authorization;
    if (typeof authorization === 'string') {
      const match = /^Bearer\s+(.+)$/i.exec(authorization);
      if (match?.[1]) {
        return match[1];
      }
    }

    const cookieHeader = client.handshake.headers.cookie;
    if (typeof cookieHeader !== 'string') {
      return null;
    }
    const cookies = cookieHeader
      .split(';')
      .reduce<Record<string, string>>((result, pair) => {
        const separator = pair.indexOf('=');
        if (separator === -1) {
          return result;
        }
        const name = pair.slice(0, separator).trim();
        const value = pair.slice(separator + 1).trim();
        try {
          result[name] = decodeURIComponent(value);
        } catch {
          result[name] = value;
        }
        return result;
      }, {});
    return cookies[ACCESS_COOKIE_NAME] ?? null;
  }
}
