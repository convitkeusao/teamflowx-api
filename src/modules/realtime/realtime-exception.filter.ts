import { Catch, Logger, type ArgumentsHost } from '@nestjs/common';
import { BaseWsExceptionFilter, WsException } from '@nestjs/websockets';
import type { BoardReply } from './realtime.types.js';

@Catch()
export class RealtimeExceptionFilter extends BaseWsExceptionFilter<unknown> {
  private readonly logger = new Logger(RealtimeExceptionFilter.name);

  constructor() {
    super({ includeCause: false });
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    const error =
      exception instanceof WsException ? exception.getError() : undefined;
    const message =
      typeof error === 'string' ? error : 'Realtime request failed.';
    if (!(exception instanceof WsException)) {
      this.logger.error(
        'Unhandled WebSocket exception',
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    const acknowledge = host.getArgByIndex<
      ((reply: BoardReply) => void) | undefined
    >(2);
    if (typeof acknowledge === 'function') {
      acknowledge({ success: false, message });
      return;
    }

    super.catch(new WsException(message), host);
  }
}
