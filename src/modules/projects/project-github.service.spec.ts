import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadGatewayException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SecretCipher } from '../../common/crypto/secret-cipher.service.js';
import { ProjectGitHubService } from './project-github.service.js';

test('project setup verifies repos granted to both the app and the authorizing user', async (t) => {
  const config = new ConfigService({
    PROJECT_GITHUB_APP_CLIENT_ID: 'app-client',
    PROJECT_GITHUB_APP_CLIENT_SECRET: 'app-secret',
    PROJECT_GITHUB_APP_SLUG: 'teamflowx',
    PROJECT_GITHUB_APP_CALLBACK_URL: 'http://localhost:5173/dashboard',
    TOTP_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  });
  const service = new ProjectGitHubService(config, new SecretCipher(config));
  const setup = service.start('creator');
  const authorization = new URL(setup.authorizationUrl);
  assert.equal(authorization.searchParams.get('state'), setup.state);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');

  let revoked = false;
  let invalidRepository = false;
  let existingAccess = false;
  let sentInvitations = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, request: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === '/login/oauth/access_token') {
      assert.ok(request.body instanceof URLSearchParams);
      assert.ok(request.body.has('code_verifier'));
      return Response.json({ access_token: 'test-token' });
    }
    if (path === '/user/installations') {
      assert.equal(new Headers(request.headers).get('Authorization'), 'Bearer test-token');
      return Response.json({ installations: [
        { id: 1, app_slug: 'teamflowx', permissions: { pull_requests: 'read', administration: 'write' } },
        { id: 2, app_slug: 'teamflowx', permissions: {} },
      ] });
    }
    if (path === '/repos/team/repo/collaborators/octocat') {
      if (request.method === 'PUT') {
        assert.ok(typeof request.body === 'string');
        assert.deepEqual(JSON.parse(request.body), { permission: 'pull' });
        sentInvitations += 1;
        return Response.json({ id: 99 }, { status: 201 });
      }
      return new Response(null, { status: existingAccess ? 204 : 404 });
    }
    assert.equal(path, '/user/installations/1/repositories');
    if (invalidRepository) return Response.json({ repositories: [{ id: 42, full_name: 'team/repo' }] });
    return Response.json({ repositories: revoked ? [] : [
      { id: 42, full_name: 'team/repo', private: true, archived: false, disabled: false, owner: { type: 'Organization' } },
      { id: 43, full_name: 'team/old', private: true, archived: true, disabled: false },
    ] });
  });

  await assert.rejects(service.exchange('someone-else', setup.state, 'code'), BadRequestException);
  const { ticket } = await service.exchange('creator', setup.state, 'code');
  const available = await service.repositories('creator', ticket);
  assert.deepEqual(available.repositories, [{ installationId: '1', id: '42', name: 'team/repo', private: true }]);
  assert.deepEqual(await service.verifyRepository('creator', ticket, '1', '42'), {
    githubInstallationId: '1', githubRepositoryId: '42', githubRepositoryName: 'team/repo',
  });
  await assert.rejects(service.verifyRepository('creator', ticket, '2', '42'), ForbiddenException);
  assert.equal(await service.inviteCollaborator('creator', ticket, '1', '42', 'octocat', 'pull'), 'sent');
  existingAccess = true;
  assert.equal(await service.inviteCollaborator('creator', ticket, '1', '42', 'octocat', 'pull'), 'access_granted');
  assert.equal(sentInvitations, 1);
  revoked = true;
  await assert.rejects(service.verifyRepository('creator', ticket, '1', '42'), ForbiddenException);
  invalidRepository = true;
  await assert.rejects(service.repositories('creator', ticket), BadGatewayException);
});
