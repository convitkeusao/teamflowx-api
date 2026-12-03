import assert from 'node:assert/strict';
import { URI } from 'otpauth';
import { oauthEmail } from './providers.mjs';
import { origin } from './server.mjs';

async function oauth(http, provider, link = false) {
  const path = '/auth/oauth/' + provider;
  const location = link ? (await http.post(path + '/link')).authorizationUrl : await http.get(path, 302);
  const authorization = new URL(location);
  assert.equal(authorization.hostname, provider === 'google' ? 'accounts.google.com' : 'github.com');
  const state = authorization.searchParams.get('state');
  assert.ok(state);
  const callback = await http.get(path + '/callback?' + new URLSearchParams({ state, code: provider + '-code' }), 302);
  const result = new URL(callback);
  assert.equal(result.origin, origin);
  assert.equal(result.searchParams.get('provider'), provider);
  assert.equal(result.searchParams.get('error'), null);
  return result;
}

export async function checkAuth(api) {
  const guest = api.client('/api');
  await guest.get('/users/me', 401);
  await guest.request('POST', '/auth/login', { body: { email: oauthEmail }, headers: { origin: 'http://other.example.test' }, status: 403 });
  const { http, user } = await api.account(oauthEmail, '/api');
  assert.equal((await http.get('/users/me')).user.id, user.id);

  for (const provider of ['github', 'google']) {
    assert.equal((await oauth(http, provider, true)).searchParams.get('linked'), 'true');
  }
  assert.equal((await http.get('/users/me')).user.username, 'test-account');
  const second = api.client();
  assert.equal((await oauth(second, 'github')).pathname, '/auth/callback');
  assert.equal((await second.get('/users/me')).user.id, user.id);
  const { sessions } = await http.get('/auth/sessions');
  assert.equal(sessions.length, 2);
  const other = sessions.find(session => !session.current);
  assert.ok(other);
  assert.deepEqual(await http.delete('/auth/sessions/' + other.id), { currentSessionRevoked: false });
  await second.get('/users/me', 401);

  const setup = await http.post('/auth/totp/setup');
  const generator = URI.parse(setup.otpauthUrl);
  assert.equal(generator.secret.base32, setup.manualKey);
  const { recoveryCodes } = await http.post('/auth/totp/enable', { code: generator.generate() });
  assert.ok(recoveryCodes.length >= 2);
  const mfa = api.client();
  assert.equal((await oauth(mfa, 'google')).pathname, '/auth/mfa');
  await mfa.get('/users/me', 401);
  const verified = await mfa.post('/auth/mfa/verify', { code: recoveryCodes[0] }, 200);
  assert.equal(verified.user.id, user.id);
  await mfa.post('/auth/totp/disable', { code: recoveryCodes[1] });

  const oldSession = (await mfa.get('/auth/sessions')).sessions.find(session => session.current);
  const refresh = await mfa.post('/auth/refresh');
  assert.ok(refresh.accessToken);
  assert.equal(refresh.user.id, user.id);
  const active = (await mfa.get('/auth/sessions')).sessions;
  assert.equal(active.length, 1);
  assert.notEqual(active[0].id, oldSession.id);
  await mfa.post('/auth/logout');
  await mfa.get('/users/me', 401);
  await mfa.post('/auth/refresh', undefined, 401);

  const closing = api.client();
  assert.equal((await oauth(closing, 'google')).pathname, '/auth/callback');
  const deletion = await closing.post('/users/me/deletion-otp');
  assert.equal(deletion.totpRequired, false);
  await closing.delete('/users/me', { code: await api.readOtp(oauthEmail, true) });
  await closing.get('/users/me', 401);
}
