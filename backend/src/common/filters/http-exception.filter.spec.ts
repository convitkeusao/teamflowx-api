import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ForbiddenException, NotFoundException, UnauthorizedException, type ArgumentsHost } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { HttpExceptionFilter } from './http-exception.filter.js';

test('the HTTP filter normalizes statuses, DTO errors and existing application codes', () => {
  const responses: { body: unknown; status: number }[] = [];
  const adapter = {
    httpAdapter: {
      isHeadersSent: () => false,
      reply: (_response: unknown, body: unknown, status: number) => responses.push({ body, status }),
    },
  } as unknown as HttpAdapterHost;
  const filter = new HttpExceptionFilter(adapter);
  const host = { switchToHttp: () => ({ getResponse: () => ({}) }) } as ArgumentsHost;
  filter.catch(new BadRequestException(['name is required']), host);
  filter.catch(new UnauthorizedException(), host);
  filter.catch(new ForbiddenException({ code: 'TOTP_REQUIRED', message: 'Enter your code' }), host);
  filter.catch(new NotFoundException(), host);
  filter.catch({ statusCode: 400, message: 'unsanitized parser error' }, host);

  assert.deepEqual(responses, [
    { status: 400, body: { statusCode: 400, error: 'Bad Request', message: 'name is required', details: ['name is required'] } },
    { status: 401, body: { statusCode: 401, error: 'Unauthorized', message: 'Unauthorized' } },
    { status: 403, body: { statusCode: 403, error: 'Forbidden', code: 'TOTP_REQUIRED', message: 'Enter your code' } },
    { status: 404, body: { statusCode: 404, error: 'Not Found', message: 'Not Found' } },
    { status: 400, body: { statusCode: 400, error: 'Bad Request', message: 'Bad Request' } },
  ]);
});
