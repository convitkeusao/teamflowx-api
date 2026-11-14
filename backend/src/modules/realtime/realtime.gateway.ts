import { ACCESS_COOKIE_NAME } from '../auth/auth.constants.js';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  Logger,
  OnApplicationShutdown,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import type { Namespace, Socket } from 'socket.io';
import { Interval } from '@nestjs/schedule';
import { JwtStrategy } from '../auth/strategies/jwt.strategy.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { boardRoomName, REALTIME_EVENTS } from './realtime.constants.js';
import { RealtimeService } from './realtime.service.js';
import type { RealtimeSocketData } from './realtime.types.js';

interface BoardPayload {
  boardId: string;
}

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

type Ack = (response: {
  success: boolean;
  boardId?: string;
  message?: string;
}) => void;

@Injectable()
@WebSocketGateway({
  namespace: '/',
  cors: {
    origin: isAllowedRealtimeOrigin,
    credentials: true,
  },
})
export class RealtimeGateway
  implements
    OnGatewayInit<Namespace>,
    OnGatewayConnection,
    OnApplicationShutdown
{
  @WebSocketServer()
  server!: Namespace;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly jwtStrategy: JwtStrategy,
    private readonly prisma: PrismaService,
    private readonly realtimeService: RealtimeService,
  ) {}

  afterInit(server: Namespace): void {
    this.realtimeService.setServer(server);
  }

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.getAccessToken(client);
      if (!token) {
        throw new UnauthorizedException('Realtime authentication required.');
      }
      const user = await this.jwtStrategy.validateAccessToken(token);
      client.data = {
        userId: user.id,
        sessionId: user.sid,
        expiresAt: user.expiresAt,
        boardIds: new Set<string>(),
      } satisfies RealtimeSocketData;
      const expiry = setTimeout(
        () => client.disconnect(true),
        Math.max(0, user.expiresAt - Date.now()),
      );
      client.once('disconnect', () => clearTimeout(expiry));
    } catch (error) {
      this.logger.warn('Realtime handshake rejected.');
      client.emit('exception', {
        message:
          error instanceof Error
            ? error.message
            : 'Realtime authentication failed.',
      });
      client.disconnect(true);
    }
  }

  @SubscribeMessage(REALTIME_EVENTS.BOARD_JOIN)
  async joinBoard(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: BoardPayload,
    ack?: Ack,
  ): Promise<void> {
    try {
      const data = this.getSocketData(client);
      if (
        !(await this.realtimeService.activeSessionIds([data.sessionId])).has(
          data.sessionId,
        )
      ) {
        client.disconnect(true);
        throw new UnauthorizedException(
          'Realtime session is no longer active.',
        );
      }
      const boardId = this.validateBoardPayload(payload);
      await this.requireBoardAccess(data.userId, boardId);
      await client.join(boardRoomName(boardId));
      data.boardIds.add(boardId);
      ack?.({ success: true, boardId });
    } catch (error) {
      ack?.({
        success: false,
        message: this.toPublicErrorMessage(error),
      });
    }
  }

  @SubscribeMessage(REALTIME_EVENTS.BOARD_LEAVE)
  async leaveBoard(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: BoardPayload,
    ack?: Ack,
  ): Promise<void> {
    try {
      const data = this.getSocketData(client);
      const boardId = this.validateBoardPayload(payload);
      await client.leave(boardRoomName(boardId));
      data.boardIds.delete(boardId);
      ack?.({ success: true, boardId });
    } catch (error) {
      ack?.({
        success: false,
        message: this.toPublicErrorMessage(error),
      });
    }
  }

  onApplicationShutdown(): void {
    this.server?.disconnectSockets(true);
  }

  @Interval(5_000)
  async disconnectRevokedSessions(): Promise<void> {
    await this.realtimeService.disconnectRevokedSessions();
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
      throw new UnauthorizedException('Realtime authentication required.');
    }
    return data as RealtimeSocketData;
  }

  private validateBoardPayload(payload: BoardPayload): string {
    if (
      !payload ||
      typeof payload.boardId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        payload.boardId,
      )
    ) {
      throw new BadRequestException('Board ID không hợp lệ.');
    }
    return payload.boardId;
  }

  private async requireBoardAccess(
    userId: string,
    boardId: string,
  ): Promise<void> {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      select: { id: true, groupId: true },
    });
    if (!board) {
      throw new NotFoundException('Không tìm thấy board.');
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        groupId_userId: {
          groupId: board.groupId,
          userId,
        },
      },
      select: { id: true },
    });
    if (!membership) {
      throw new ForbiddenException(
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

  private toPublicErrorMessage(error: unknown): string {
    if (
      error instanceof BadRequestException ||
      error instanceof UnauthorizedException ||
      error instanceof ForbiddenException ||
      error instanceof NotFoundException
    ) {
      const response = error.getResponse();
      if (typeof response === 'string') {
        return response;
      }
      if (
        typeof response === 'object' &&
        response !== null &&
        'message' in response
      ) {
        const message = response.message;
        return typeof message === 'string'
          ? message
          : Array.isArray(message)
            ? message.join(', ')
            : 'Realtime request failed.';
      }
    }
    return 'Realtime request failed.';
  }
}
