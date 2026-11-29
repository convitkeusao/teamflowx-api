import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canManageProject, canWriteProject } from './project-permissions.js';

test('project permissions preserve write and management boundaries', () => {
  assert.deepEqual(
    (['OWNER', 'MEMBER', 'VIEWER'] as const).map((role) => [canWriteProject(role), canManageProject(role)]),
    [[true, true], [true, false], [false, false]],
  );
});
