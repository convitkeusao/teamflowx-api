import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { performance } from 'node:perf_hooks';
import { blankBoard } from './kanban.mjs';
import { startApi } from './server.mjs';

const requestCount = 30;
const concurrencyLevels = [1, 2];

function percentile(samples, fraction) {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

async function runReads(http, path, concurrency, tracesByRequestId) {
  const samples = new Array(requestCount);
  const tracesBefore = new Set(tracesByRequestId.keys());
  const start = performance.now();

  let next = 0;
  async function worker() {
    while (next < requestCount) {
      const index = next++;
      const requestStart = performance.now();
      await http.get(path);
      samples[index] = performance.now() - requestStart;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsed = performance.now() - start;
  const traces = [...tracesByRequestId.values()].filter(
    (trace) =>
      !tracesBefore.has(trace.requestId) &&
      trace.method === 'GET' &&
      trace.route === '/boards/:boardId/tasks',
  );
  assert.equal(samples.length, requestCount);
  assert.equal(traces.length, requestCount);

  return {
    concurrency,
    requests: requestCount,
    elapsedMs: elapsed,
    throughput: (requestCount * 1000) / elapsed,
    p50Ms: percentile(samples, 0.5),
    p95Ms: percentile(samples, 0.95),
    maxMs: Math.max(...samples),
    sqlCallsMedian: percentile(traces.map(({ databaseQueries }) => databaseQueries), 0.5),
    sqlMsMedian: percentile(traces.map(({ spans }) => spans.db_sql?.ms ?? 0), 0.5),
  };
}

test('local API read-load simulation with PGlite', async (t) => {
  const api = await startApi(t);

  const owner = await api.account('load@example.test');
  const { path, projectPath } = await blankBoard(owner.http);
  const column = await owner.http.post(path + '/columns', { name: 'Load test' });
  for (let index = 0; index < 20; index += 1) {
    await owner.http.post(path + '/tasks', {
      columnId: column.id,
      title: `Load test task ${index + 1}`,
      clientRequestId: randomUUID(),
    });
  }

  const tasksPath = path + '/tasks?limit=250';
  await owner.http.get(tasksPath);

  for (const concurrency of concurrencyLevels) {
    const result = await runReads(
      owner.http,
      tasksPath,
      concurrency,
      api.traces,
    );
    t.diagnostic(
      `concurrency=${result.concurrency}, requests=${result.requests}, ` +
        `throughput=${result.throughput.toFixed(1)} req/s, ` +
        `HTTP p50=${result.p50Ms.toFixed(1)} ms, ` +
        `p95=${result.p95Ms.toFixed(1)} ms, max=${result.maxMs.toFixed(1)} ms, ` +
        `SQL calls median=${result.sqlCallsMedian}, ` +
        `SQL time median=${result.sqlMsMedian.toFixed(1)} ms`,
    );
  }

  await owner.http.delete(projectPath);
});
