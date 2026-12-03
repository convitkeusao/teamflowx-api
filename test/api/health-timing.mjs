import http from 'node:http';
import https from 'node:https';

// Alternate the two public GETs on a single connection. The first sample for
// each endpoint is shown separately because the HTTP or DB connection may be cold.
export async function probeHealth(baseUrl, rounds = 10) {
  const base = new URL(baseUrl);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const transport = base.protocol === 'https:' ? https : http;
  const agent = new transport.Agent({ keepAlive: true, maxSockets: 1 });
  const results = { live: [], ready: [] };
  try {
    for (let i = 0; i < rounds; i++) {
      for (const name of Object.keys(results)) {
        const url = new URL('health/' + name, base);
        const start = performance.now();
        const res = await new Promise((resolve, reject) => {
          transport.get(url, { agent, signal: AbortSignal.timeout(12_000) }, resolve).on('error', reject);
        });
        let body = '';
        for await (const chunk of res) body += chunk;
        const elapsed = performance.now() - start;
        if (res.statusCode !== 200 || JSON.parse(body).status !== 'ok') {
          throw new Error(`GET ${url.pathname}: HTTP ${res.statusCode}, expected a healthy response`);
        }
        const timing = /(?:^|,)\s*handler;dur=([\d.]+)/.exec(res.headers['server-timing'] ?? '');
        results[name].push({ elapsed, handler: timing ? Number(timing[1]) : null });
      }
    }
  } finally {
    agent.destroy();
  }
  return results;
}

if (import.meta.main) {
  const base = process.argv[2];
  if (!base) throw new Error('Usage: node test/api/health-timing.mjs <API base URL>');
  const samples = await probeHealth(base);
  function median(values) {
    const sorted = values.filter(value => value !== null).sort((a, b) => a - b);
    if (!sorted.length) return 'unavailable';
    const middle = Math.floor(sorted.length / 2);
    const value = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    return value.toFixed(1);
  }
  console.table(Object.entries(samples).map(([endpoint, [first, ...warm]]) => ({
    endpoint, requests: 1 + warm.length, 'first HTTP ms': first.elapsed.toFixed(1),
    'first handler ms': first.handler ?? 'unavailable', 'warm HTTP p50 ms': median(warm.map(item => item.elapsed)),
    'warm handler p50 ms': median(warm.map(item => item.handler)),
  })));
}
