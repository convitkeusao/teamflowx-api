import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ListBoardTasksDto } from '../../modules/tasks/dto/list-board-tasks.dto.js';
import { ListMyTasksDto } from '../../modules/tasks/dashboard/dto/list-my-tasks.dto.js';
import { pageWindow, readPage } from './pagination.js';

test('pagination DTOs retain endpoint defaults and limits', () => {
  assert.equal(new ListMyTasksDto().limit, 25);
  const board = plainToInstance(ListBoardTasksDto, { page: '2', limit: '250' });
  assert.deepEqual(validateSync(board), []);
  assert.equal(board.page, 2);
  assert.equal(board.limit, 250);
  assert.equal(validateSync(plainToInstance(ListMyTasksDto, { limit: '250' })).length, 1);
  assert.throws(() => pageWindow(100_000_001, 250), BadRequestException);
});

test('a short last page avoids a count and an out-of-range page keeps the exact total', async () => {
  let reads = 0;
  const count = async () => { reads++; return 23; };
  const last = await readPage(pageWindow(2, 20), async () => ['a', 'b', 'c'], count);
  assert.deepEqual(last.meta, { page: 2, limit: 20, total: 23, totalPages: 2 });
  assert.equal(reads, 0);
  const unused = await readPage(pageWindow(3, 20), async () => [], count);
  assert.deepEqual(unused.meta, { page: 3, limit: 20, total: 23, totalPages: 2 });
  assert.equal(reads, 1);
});
