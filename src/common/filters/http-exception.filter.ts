import { Catch, HttpException, HttpStatus, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { STATUS_CODES } from 'node:http';
import type { HttpErrorResponse } from '../types/api-contracts.js';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<unknown>();
    const { httpAdapter } = this.adapterHost;
    if (httpAdapter.isHeadersSent(response)) {
      httpAdapter.end(response);
      return;
    }

    const httpException = exception instanceof HttpException;
    const externalStatus = typeof exception === 'object' && exception !== null && 'statusCode' in exception
      && typeof exception.statusCode === 'number' && Number.isInteger(exception.statusCode)
      && exception.statusCode >= 400 && exception.statusCode < 500 ? exception.statusCode : undefined;
    const status = httpException ? exception.getStatus() : externalStatus ?? HttpStatus.INTERNAL_SERVER_ERROR;
    const error = STATUS_CODES[status] ?? 'Request failed';
    const payload: HttpErrorResponse = { statusCode: status, error, message: error };

    if (httpException) {
      const body = exception.getResponse();
      const message = typeof body === 'string' ? body : 'message' in body ? body.message : undefined;
      if (typeof body === 'object' && 'code' in body && typeof body.code === 'string') payload.code = body.code;
      if (typeof message === 'string' && message) payload.message = message;
      if (Array.isArray(message)) {
        const details = message.filter((value): value is string => typeof value === 'string');
        if (details.length) {
          payload.message = details.join(' ');
          payload.details = details;
        }
      }
    } else if (!externalStatus) {
      this.logger.error('Unhandled HTTP exception', exception instanceof Error ? exception.stack : undefined);
    }

    httpAdapter.reply(response, payload, status);
  }
}
