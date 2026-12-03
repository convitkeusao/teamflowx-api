import assert from 'node:assert/strict';
import test from 'node:test';
import { startApi } from './server.mjs';
import { mockProviders } from './providers.mjs';
import { checkAuth } from './auth.mjs';
import { checkProjects } from './projects.mjs';
import { checkKanban } from './kanban.mjs';
import { checkRealtime } from './realtime.mjs';
import { checkLatency } from './latency.mjs';
import { probeHealth } from './health-timing.mjs';

test('TeamflowX API', async t => {
  const providers = mockProviders(t);
  const api = await startApi(t);
  await t.test('public HTTP endpoints and API proxy', async () => {
    const http = api.client();
    assert.equal(await http.get('/'), 'Welcome to Teamflow X!');
    assert.match(await http.request('GET', '/', { headers: { accept: 'text/html' } }), /TeamflowX API/);
    assert.deepEqual(await http.get('/health/live'), { status: 'ok' });
    assert.deepEqual(await api.client('/api').get('/health/ready'), { status: 'ok' });
    const { live, ready } = await probeHealth(api.base, 2);
    assert.equal(live.length, 2);
    assert.ok(ready.every(sample => sample.handler !== null));
  });
  await t.test('email OTP, OAuth, sessions, MFA and account deletion', () => checkAuth(api));
  const owner = await api.account('owner@example.test');
  const member = await api.account('member@example.test');
  for (const root of ['/projects', '/groups']) {
    await t.test(root + ' projects, GitHub repositories, invitations, roles and tags',
      context => checkProjects(context, api, root, owner, member, providers));
  }
  await t.test('Kanban writes, readback, cover upload, activities, archive and deletion', () => checkKanban(owner));
  await t.test('realtime join, HTTP write, pushed task and leave', () => checkRealtime(api, owner));
  await t.test('HTTP latency and database round trips', context => checkLatency(context, api, owner));
  await t.test('HTTP route coverage', context => api.verifyCoverage(context));
});
