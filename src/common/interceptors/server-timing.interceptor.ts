import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import { tap } from 'rxjs';
import { appendPerformanceTiming } from '../http/request-performance.js';

@Injectable()
export class ServerTimingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();

    const response = context.switchToHttp().getResponse<Response>();
    const startedAt = performance.now();
    const report = () => {
      if (response.headersSent) return;
      const duration = performance.now() - startedAt;
      response.append('Server-Timing', `handler;dur=${duration.toFixed(1)}`);
      appendPerformanceTiming(response);
    };

    return next.handle().pipe(tap({ next: report, error: report }));
  }
}
