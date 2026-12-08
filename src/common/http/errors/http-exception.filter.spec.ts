import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IsString } from 'class-validator';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Module,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { HttpApiModule } from '../http-api.module.js';

class ExampleDto {
  @IsString()
  name!: string;
}

@Controller()
class ErrorsController {
  @Post()
  create(@Body() body: ExampleDto) {
    return body;
  }

  @Get('unauthorized')
  unauthorized() {
    throw new UnauthorizedException();
  }

  @Get('forbidden')
  forbidden() {
    throw new ForbiddenException({
      code: 'TOTP_REQUIRED',
      message: 'Enter your code',
    });
  }

  @Get('error')
  unexpected() {
    throw new Error('Internal failure details');
  }
}

@Module({ imports: [HttpApiModule], controllers: [ErrorsController] })
class ErrorsTestModule {}

test('Nest HTTP filters preserve validation and application errors and hide unexpected errors', async (t) => {
  const app = await NestFactory.create(ErrorsTestModule, { logger: false });
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const json = { 'content-type': 'application/json' };

  const cases: {
    path: string;
    init?: RequestInit;
    expected: {
      statusCode: number;
      error: string;
      message: string;
      details?: string[];
      code?: string;
    };
  }[] = [
    {
      path: '/',
      init: { method: 'POST', headers: json, body: '{}' },
      expected: {
        statusCode: 400,
        error: 'Bad Request',
        message: 'name must be a string',
        details: ['name must be a string'],
      },
    },
    {
      path: '/',
      init: { method: 'POST', headers: json, body: '{' },
      expected: {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Bad Request',
      },
    },
    {
      path: '/unauthorized',
      expected: {
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Unauthorized',
      },
    },
    {
      path: '/forbidden',
      expected: {
        statusCode: 403,
        error: 'Forbidden',
        code: 'TOTP_REQUIRED',
        message: 'Enter your code',
      },
    },
    {
      path: '/missing',
      expected: {
        statusCode: 404,
        error: 'Not Found',
        message: 'Cannot GET /missing',
      },
    },
    {
      path: '/error',
      expected: {
        statusCode: 500,
        error: 'Internal Server Error',
        message: 'Internal Server Error',
      },
    },
  ];

  for (const { path, init, expected } of cases) {
    const response = await fetch(new URL(path, url), init);
    assert.equal(response.status, expected.statusCode);
    assert.deepEqual(await response.json(), expected);
  }
});
