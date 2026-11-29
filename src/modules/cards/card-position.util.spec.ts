import assert from 'node:assert/strict';
import { test } from 'node:test';
import { insertCardAtPosition } from './card-position.util.js';

test('card insertion clamps to the end and leaves its input untouched', () => {
  const existing = [{ id: 'a' }, { id: 'b' }];
  assert.deepEqual(insertCardAtPosition(existing, 'moved', 100), { order: ['a', 'b', 'moved'], position: 2 });
  assert.deepEqual(existing, [{ id: 'a' }, { id: 'b' }]);
  assert.deepEqual(insertCardAtPosition([], 'moved', 100), { order: ['moved'], position: 0 });
});
