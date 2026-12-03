import assert from 'node:assert/strict';

export const oauthEmail = 'account@example.test';
export const repository = { id: 42, full_name: 'test-org/kanban', private: false, archived: false, disabled: false, owner: { type: 'Organization' } };

// Only the provider side of the HTTP exchange is simulated. Redirects, state,
// provider parsing, identity linking, tickets and database writes run in Nest.
export function mockProviders(t) {
  const collaboratorWrites = [];
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    switch (`${method} ${url.origin}${url.pathname}`) {
      case 'POST https://github.com/login/oauth/access_token': {
        const params = init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : JSON.parse(init.body);
        if (params.client_id === 'test-project') {
          assert.equal(params.code, 'project-code');
          assert.ok(params.code_verifier);
        } else {
          assert.equal(params.client_id, 'test-github');
          assert.equal(params.code, 'github-code');
        }
        return Response.json({ access_token: 'test-github-token' });
      }
      case 'POST https://oauth2.googleapis.com/token':
        assert.equal(init.body.get('client_id'), 'test-google');
        assert.equal(init.body.get('code'), 'google-code');
        return Response.json({ access_token: 'test-google-token' });
      case 'GET https://openidconnect.googleapis.com/v1/userinfo':
        return Response.json({ sub: 'google-account', email: oauthEmail, email_verified: true, name: 'Test Account' });
      case 'GET https://api.github.com/user':
        return Response.json({ id: 12, login: 'test-account', name: 'Test Account' });
      case 'GET https://api.github.com/user/emails':
        return Response.json([{ email: oauthEmail, primary: true, verified: true }]);
      case 'GET https://api.github.com/user/installations':
        return Response.json({ installations: [{ id: 7, app_slug: 'test-app', permissions: { pull_requests: 'read', administration: 'write' } }] });
      case 'GET https://api.github.com/user/installations/7/repositories':
        return Response.json({ repositories: [repository] });
      case 'GET https://api.github.com/repos/test-org/kanban/collaborators/test-member':
        return new Response(null, { status: 404 });
      case 'PUT https://api.github.com/repos/test-org/kanban/collaborators/test-member':
        collaboratorWrites.push(JSON.parse(init.body));
        return Response.json({}, { status: 201 });
      case 'GET https://api.github.com/repos/test-org/kanban/pulls/8':
        return Response.json({ title: 'Test pull request', state: 'open', merged: false, draft: false });
      default:
        throw new Error(`Unexpected outbound HTTP request: ${method} ${url.origin}${url.pathname}`);
    }
  });
  return { collaboratorWrites };
}
