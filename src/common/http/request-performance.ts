import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { RequestHandler, Response } from 'express';

const requests = new AsyncLocalStorage<{
  startedAt: number;
  spans: Map<string, { count: number; ms: number }>;
  completed: boolean;
}>();

export function startPerformanceSpan(name: string): () => void {
  const trace = requests.getStore();
  if (!trace || trace.completed) return () => {};
  const start = performance.now();
  return () => {
    if (trace.completed) return;
    const span = trace.spans.get(name) ?? { count: 0, ms: 0 };
    span.count++;
    span.ms += performance.now() - start;
    trace.spans.set(name, span);
  };
}

export async function measurePerformance<T>(name: string, work: () => PromiseLike<T>): Promise<T> {
  const end = startPerformanceSpan(name);
  try {
    return await work();
  } finally {
    end();
  }
}

export function appendPerformanceTiming(response: Response): void {
  const trace = requests.getStore();
  if (!trace || response.headersSent) return;
  for (const [name, { ms }] of trace.spans) {
    response.append('Server-Timing', `${name};dur=${ms.toFixed(1)}`);
  }
  response.append('Server-Timing', `app_to_handler_result;dur=${(performance.now() - trace.startedAt).toFixed(1)}`);
}

export function shouldSamplePerformance(sampleRate: number): boolean {
  return Number.isFinite(sampleRate) && sampleRate > 0 && Math.random() < sampleRate;
}

export function monitorProcessPerformance(sampleRate: number): () => void {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return () => {};
  const delay = monitorEventLoopDelay({ resolution: 20 });
  delay.enable();
  const interval = setInterval(() => {
    if (delay.count) console.info(JSON.stringify({
      event: 'event_loop_performance',
      p95Ms: delay.percentile(95) / 1e6,
      p99Ms: delay.percentile(99) / 1e6,
      maxMs: delay.max / 1e6,
    }));
    delay.reset();
  }, 30_000).unref();
  return () => {
    clearInterval(interval);
    delay.disable();
  };
}

export function requestPerformance(sampleRate: number): RequestHandler {
  return (request, response, next) => {
    if (!shouldSamplePerformance(sampleRate)) return next();
    const requestId = randomUUID();
    const trace = { startedAt: performance.now(), spans: new Map<string, { count: number; ms: number }>(), completed: false };
    response.setHeader('X-Request-Id', requestId);
    const report = (outcome: 'finished' | 'closed') => {
      if (trace.completed) return;
      trace.completed = true;
      console.info(JSON.stringify({
        event: 'http_performance',
        requestId,
        method: request.method,
        route: request.route?.path ?? null,
        status: response.statusCode,
        outcome,
        contentLength: response.getHeader('Content-Length') ?? null,
        ms: performance.now() - trace.startedAt,
        databaseQueries: trace.spans.get('db_sql')?.count ?? 0,
        spans: Object.fromEntries(trace.spans),
      }));
    };
    response.once('finish', () => report('finished'));
    response.once('close', () => report('closed'));
    requests.run(trace, next);
  };
}
