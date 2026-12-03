import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

export const origin = 'http://frontend.example.test';
const root = new URL('../../', import.meta.url);
const run = promisify(execFile);
const httpFetch = globalThis.fetch;

class ApiClient {
  cookies = new Map();

  constructor(base, prefix) {
    this.base = base;
    this.prefix = prefix;
  }

  cookieHeader(path) {
    return [...this.cookies.values()]
      .filter(cookie => path === cookie.path || path.startsWith(cookie.path.endsWith('/') ? cookie.path : cookie.path + '/'))
      .map(cookie => cookie.pair).join('; ');
  }

  async request(method, path, { body, status = method === 'POST' ? 201 : 200, headers } = {}) {
    const url = new URL(this.prefix + path, this.base);
    const response = await httpFetch(url, {
      method, redirect: 'manual', signal: AbortSignal.timeout(15_000),
      headers: {
        origin, cookie: this.cookieHeader(url.pathname),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.lastRequestId = response.headers.get('x-request-id');
    for (const value of response.headers.getSetCookie()) {
      const [pair, ...attributes] = value.split('; ');
      const cookiePath = attributes.find(item => item.startsWith('Path='))?.slice(5) ?? '/';
      const key = cookiePath + ':' + pair.slice(0, pair.indexOf('='));
      if (pair.slice(pair.indexOf('=') + 1) === '') this.cookies.delete(key);
      else this.cookies.set(key, { path: cookiePath, pair });
    }
    const data = response.headers.get('content-type')?.includes('application/json')
      ? await response.json() : await response.text();
    // Only report the error message. Successful auth responses can contain credentials.
    assert.equal(response.status, status, `${method} ${url.pathname} returned ${response.status} (expected ${status}). ${data?.message ?? ''}`);
    if (status >= 400) assert.equal(data.statusCode, status);
    return status === 302 ? response.headers.get('location') : data;
  }

  get(path, status) { return this.request('GET', path, { status }); }
  post(path, body, status) { return this.request('POST', path, { body, status }); }
  patch(path, body, status) { return this.request('PATCH', path, { body, status }); }
  put(path, body, status) { return this.request('PUT', path, { body, status }); }
  delete(path, body, status) { return this.request('DELETE', path, { body, status }); }
}

export async function startApi(t) {
  const cleanup = new AsyncDisposableStack();
  t.after(() => cleanup.disposeAsync());
  const db = await PGlite.create({ extensions: { pg_trgm } });
  cleanup.defer(() => db.close());
  await db.exec(await readFile(new URL('auth-baseline.sql', import.meta.url), 'utf8'));
  const migrations = new URL('prisma/migrations/', root);
  const directories = (await readdir(migrations, { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  for (const directory of directories) {
    const sql = await readFile(new URL(directory + '/migration.sql', migrations), 'utf8');
    try { await db.exec(sql); }
    catch (cause) { throw new Error(`Migration ${directory}: ${cause.message}`, { cause }); }
  }
  const pg = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0, maxConnections: 12 });
  await pg.start();
  cleanup.defer(() => pg.stop());
  const dbUrl = `postgresql://postgres:postgres@${pg.getServerConn()}/postgres`;
  Object.assign(process.env, {
    NODE_ENV: 'test', PORT: '0', DATABASE_URL: dbUrl, DATABASE_URL_POOLED: dbUrl,
    JWT_ACCESS_SECRET: randomBytes(32).toString('hex'), JWT_MFA_SECRET: randomBytes(32).toString('hex'),
    OTP_PEPPER: randomBytes(32).toString('hex'), TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    FRONTEND_URL: origin, TRUSTED_PROXY_ADDRESSES: '', PERFORMANCE_SAMPLE_RATE: '1', PRISMA_QUERY_LOG: 'false',
    GITHUB_CLIENT_ID: 'test-github', GITHUB_CLIENT_SECRET: 'test-only',
    GOOGLE_CLIENT_ID: 'test-google', GOOGLE_CLIENT_SECRET: 'test-only',
    GITHUB_REDIRECT_URI: origin + '/auth/oauth/github/callback', GOOGLE_REDIRECT_URI: origin + '/auth/oauth/google/callback',
    PROJECT_GITHUB_APP_SLUG: 'test-app', PROJECT_GITHUB_APP_CLIENT_ID: 'test-project', PROJECT_GITHUB_APP_CLIENT_SECRET: 'test-only',
    PROJECT_GITHUB_APP_CALLBACK_URL: origin + '/dashboard', CHECKPOINT_DISABLE: '1',
  });

  // Compile with decorator metadata just as in the backend build, including on a fresh checkout.
  const cwd = fileURLToPath(root);
  await run(process.execPath, ['node_modules/prisma/build/index.js', 'generate', '--config', 'prisma7.config.ts'], { cwd });
  await run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], { cwd });
  const { SecretCipher } = await import('../../dist/src/common/crypto/secret-cipher.service.js');
  const traces = new Map();
  const visited = new Set();
  const info = console.info.bind(console);
  t.mock.method(console, 'info', (message, ...args) => {
    if (typeof message !== 'string' || !message.startsWith('{"event":')) return info(message, ...args);
    const trace = JSON.parse(message);
    if (trace.event !== 'http_performance') return;
    traces.set(trace.requestId, trace);
    if (trace.status < 400) visited.add(trace.method + ' ' + trace.route);
  });
  // Run the real entry point. Retain its app for route discovery and shutdown,
  // and restrict its ephemeral listener to this machine.
  let app;
  const create = NestFactory.create.bind(NestFactory);
  const factory = t.mock.method(NestFactory, 'create', async (module, options) => {
    app = await create(module, { ...options, logger: ['error'], abortOnError: false });
    cleanup.defer(() => app.close());
    const server = app.getHttpServer();
    const listen = server.listen.bind(server);
    t.mock.method(server, 'listen', (port, callback) => listen(port, '127.0.0.1', callback));
    return app;
  });
  try { await import('../../dist/src/main.js'); }
  finally { factory.mock.restore(); }
  const cipher = app.get(SecretCipher);
  const base = await app.getUrl();
  const routes = app.getHttpAdapter().getInstance().router.stack.flatMap(({ route }) =>
    route ? Object.keys(route.methods).filter(method => method !== '_all')
      .map(method => method.toUpperCase() + ' ' + route.path) : []);

  const client = (prefix = '') => new ApiClient(base, prefix);
  async function readOtp(email, deletion = false) {
    const { rows } = await db.query(
      `SELECT code_encrypted FROM email_otps WHERE email = $1
       AND (deletion_session_id IS NOT NULL) = $2 AND consumed_at IS NULL AND revoked_at IS NULL
       ORDER BY created_at DESC LIMIT 1`, [email, deletion]);
    assert.ok(rows[0]?.code_encrypted, 'Expected a queued email OTP for the test account');
    return cipher.decrypt(rows[0].code_encrypted);
  }
  return {
    base, client, readOtp, traces,
    async account(email, prefix) {
      const http = client(prefix);
      await http.post('/auth/login', { email });
      const { status, user } = await http.post('/auth/login/verify-otp', { email, code: await readOtp(email) });
      assert.equal(status, 'authenticated');
      assert.equal(user.email, email);
      return { http, user };
    },
    async invitationToken(invitationId) {
      const { rows } = await db.query(
        "SELECT secret FROM mail_outbox WHERE kind = 'invitation' AND reference = $1 ORDER BY created_at DESC LIMIT 1",
        [invitationId]);
      assert.ok(rows[0]?.secret, 'Expected an invitation in the test mail outbox');
      return new URL(cipher.decrypt(rows[0].secret)).searchParams.get('token');
    },
    verifyCoverage(context) {
      const missing = routes.filter(route => !visited.has(route)).sort();
      context.diagnostic(`${routes.length - missing.length}/${routes.length} HTTP routes, ${traces.size} HTTP requests, ${directories.length} migrations`);
      assert.ok(routes.length > 0, 'Expected registered HTTP routes');
      assert.deepEqual(missing, [], 'Registered HTTP routes without a successful HTTP response');
    },
  };
}
