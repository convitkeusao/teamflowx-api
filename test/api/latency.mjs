import assert from 'node:assert/strict';
import { blankBoard } from './kanban.mjs';

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

export async function checkLatency(t, api, { http, user }) {
  const { path, projectPath } = await blankBoard(http);
  const column = await http.post(path + '/columns', { name: 'Backlog' });
  const tasks = path + '/tasks';
  const create = () => http.post(tasks, { columnId: column.id, title: 'Timing sample', assigneeId: user.id });
  const first = await create();
  for (let i = 1; i < 10; i++) await create();

  const cases = [
    ['GET /health/live', () => http.get('/health/live')],
    ['GET /health/ready', () => http.get('/health/ready')],
    ['GET /users/me', () => http.get('/users/me')],
    ['GET /boards/:boardId/tasks', () => http.get(tasks)],
    ['GET /tasks/:taskId', () => http.get('/tasks/' + first.id)],
    ['POST /boards/:boardId/tasks', create],
  ];
  for (const [label, request] of cases) {
    await request();
    const totals = [], dbTimes = [], queries = [];
    for (let i = 0; i < 10; i++) {
      const start = performance.now();
      await request();
      totals.push(performance.now() - start);
      const trace = api.traces.get(http.lastRequestId);
      assert.ok(trace, 'Expected an HTTP performance trace');
      assert.equal(trace.method + ' ' + trace.route, label);
      dbTimes.push(trace.spans.db_sql?.ms ?? 0);
      queries.push(trace.databaseQueries);
    }
    t.diagnostic(`${label} | local n=10, HTTP p50=${percentile(totals, .5).toFixed(1)} ms, p95=${percentile(totals, .95).toFixed(1)} ms, SQL calls=${percentile(queries, .5)}, SQL p50=${percentile(dbTimes, .5).toFixed(1)} ms`);
  }
  await http.delete(projectPath);
}
