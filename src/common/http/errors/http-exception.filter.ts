import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
} from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import { STATUS_CODES } from 'node:http';

interface HttpErrorResponse {
  statusCode: number;
  error: string;
  message: string;
  code?: string;
  details?: string[];
}

@Catch()
export class HttpExceptionFilter extends BaseExceptionFilter<unknown> {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(adapterHost: HttpAdapterHost) {
    super(adapterHost.httpAdapter);
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    const payload = this.toResponse(exception);
    super.catch(new HttpException(payload, payload.statusCode), host);
  }

  private toResponse(exception: unknown): HttpErrorResponse {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const error = STATUS_CODES[statusCode] ?? 'Request failed';
      if (
        statusCode === HttpStatus.BAD_REQUEST &&
        exception.cause instanceof SyntaxError &&
        'type' in exception.cause &&
        exception.cause.type === 'entity.parse.failed'
      ) {
        return { statusCode, error, message: error };
      }

      const body = exception.getResponse();
      const fields =
        typeof body === 'object' && body !== null ? body : undefined;
      const message =
        typeof body === 'string'
          ? body
          : fields && 'message' in fields
            ? fields.message
            : undefined;
      const code =
        fields && 'code' in fields && typeof fields.code === 'string'
          ? fields.code
          : exception.errorCode;
      const details = Array.isArray(message)
        ? message.filter(
            (value): value is string =>
              typeof value === 'string' && value.length > 0,
          )
        : [];

      return {
        statusCode,
        error,
        message:
          (typeof message === 'string' ? message : details.join(' ')) || error,
        ...(code ? { code } : {}),
        ...(details.length ? { details } : {}),
      };
    }

    if (
      this.isHttpError(exception) &&
      exception.statusCode >= 400 &&
      exception.statusCode < 500
    ) {
      const error = STATUS_CODES[exception.statusCode] ?? 'Request failed';
      return { statusCode: exception.statusCode, error, message: error };
    }

    this.logger.error(
      'Unhandled HTTP exception',
      exception instanceof Error ? exception.stack : undefined,
    );
    const error = 'Internal Server Error';
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error,
      message: error,
    };
  }
}
